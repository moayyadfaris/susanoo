const crypto = require('crypto')
const { ErrorWrapper, errorCodes } = require('backend-core')
const BaseService = require('../BaseService')
const S3Client = require('../../clients/S3Client')
const { SNIFF_BYTES, extensionFor, isSupportedType, matchesDeclaredType, normalizeType } = require('./fileContent')

const UPLOAD_EXPIRES_IN = 15 * 60 // seconds
const ABANDONED_AFTER = 24 * 60 * 60 * 1000 // milliseconds

const STATUS = {
  PENDING_UPLOAD: 'pending_upload',
  VERIFYING: 'verifying',
  SAFE: 'safe',
  REJECTED: 'rejected'
}
const UNFINISHED = [STATUS.PENDING_UPLOAD, STATUS.VERIFYING, STATUS.REJECTED]
const UNUSABLE = [...UNFINISHED, 'quarantined', 'blocked']

const uploadKeyOf = attachment => `incoming/${attachment.path}`

const fail = (code, message, meta) => new ErrorWrapper({ ...code, message, layer: 'AttachmentService', ...(meta && { meta }) })

/**
 * Uploads go from the client straight to S3, so file contents never pass through the API:
 *
 * 1. startUpload: check what the client declares, and sign an upload to a temporary key
 * 2. the client uploads to S3
 * 3. completeUpload: check the size and the real type, then copy the file to its own key
 *
 * The signed upload can be reused until it expires, so the client could replace the file
 * after it was checked. Therefore step 3 reads and copies one version of it (its ETag),
 * to a key that was never given to the client.
 */
class AttachmentService extends BaseService {
  constructor (options = {}) {
    super(options)
    this.attachmentDAO = options.attachmentDAO || require('../../database/dao/AttachmentDAO')
    this.s3 = options.s3 || require('../../config').s3
    this.storage = this.s3.client
  }

  async startUpload ({ userId, originalName, mimeType, size, category }) {
    return this.executeOperation('startUpload', async () => {
      if (!isSupportedType(mimeType)) {
        throw fail(errorCodes.VALIDATION, `Files of type ${mimeType} are not supported`)
      }
      const maxSize = this.s3.getMaxSizeForType(mimeType)
      if (size > maxSize) {
        throw fail(errorCodes.VALIDATION, `File is too large: at most ${maxSize} bytes are allowed for ${mimeType}`)
      }

      const attachment = await this.attachmentDAO.query().insert({
        userId,
        originalName,
        mimeType: normalizeType(mimeType),
        size,
        category,
        path: `attachments/${userId}/${crypto.randomUUID()}.${extensionFor(mimeType)}`,
        securityStatus: STATUS.PENDING_UPLOAD
      }).returning('*')

      const upload = await this.storage.createUpload({
        key: uploadKeyOf(attachment),
        contentType: attachment.mimeType,
        size,
        expiresIn: UPLOAD_EXPIRES_IN
      })
      return {
        attachmentId: attachment.id,
        upload: { method: 'POST', ...upload },
        expiresAt: new Date(Date.now() + UPLOAD_EXPIRES_IN * 1000).toISOString()
      }
    }, { userId, mimeType, size })
  }

  async completeUpload ({ userId, attachmentId }) {
    return this.executeOperation('completeUpload', async () => {
      const attachment = await this.attachmentDAO.query().findOne({ id: attachmentId, userId })
      if (!attachment) throw fail(errorCodes.NOT_FOUND, 'Upload not found')

      // Of two simultaneous requests, only one continues
      if (!await this.changeStatus(attachment, STATUS.PENDING_UPLOAD, STATUS.VERIFYING)) {
        throw fail(errorCodes.DB_DUPLICATE_CONFLICT, 'This upload was already completed')
      }

      let problem
      try {
        problem = await this.checkAndCopy(attachment)
      } catch (error) {
        await this.changeStatus(attachment, STATUS.VERIFYING, STATUS.PENDING_UPLOAD)
        if (S3Client.isVersionMismatch(error)) {
          throw fail(errorCodes.DB_DUPLICATE_CONFLICT, 'The file changed while it was being checked; complete the upload again')
        }
        throw error
      }

      if (problem) {
        await this.changeStatus(attachment, STATUS.VERIFYING, STATUS.REJECTED)
        await this.removeObjects([uploadKeyOf(attachment)])
        throw fail(errorCodes.UNPROCESSABLE_ENTITY, problem)
      }

      if (!await this.changeStatus(attachment, STATUS.VERIFYING, STATUS.SAFE)) {
        await this.removeObjects([attachment.path])
        throw fail(errorCodes.NOT_FOUND, 'Upload not found')
      }
      await this.removeObjects([uploadKeyOf(attachment)])

      const { id, originalName, mimeType, size, category, url, downloadUrl, createdAt } =
        (await this.attachmentDAO.query().findById(attachmentId)).toJSON()
      return { id, originalName, mimeType, size, category, url, downloadUrl, createdAt }
    }, { userId, attachmentId })
  }

  /** Returns why the file is refused, or nothing when it was copied to its own key */
  async checkAndCopy (attachment) {
    const uploadKey = uploadKeyOf(attachment)
    const stored = await this.storage.stat(uploadKey)
    if (!stored) throw fail(errorCodes.DB_DUPLICATE_CONFLICT, 'The file has not been uploaded yet')
    if (stored.size !== attachment.size) return `Expected ${attachment.size} bytes, received ${stored.size}`

    const start = await this.storage.readStart(uploadKey, SNIFF_BYTES, stored.etag)
    if (!await matchesDeclaredType(start, attachment.mimeType)) {
      return `The file content is not ${attachment.mimeType}`
    }
    await this.storage.copyVersion(uploadKey, attachment.path, stored.etag, attachment.mimeType)
  }

  async changeStatus (attachment, from, to) {
    return this.attachmentDAO.query()
      .patch({ securityStatus: to })
      .where({ id: attachment.id, securityStatus: from })
  }

  /**
   * The given attachments, when the user may attach all of them: finished uploads that
   * belong to the user, or that are already part of the story being edited.
   */
  async getUsable (ids, { userId, storyId, transaction }) {
    const uniqueIds = [...new Set(ids)]
    const attachments = await this.attachmentDAO.query(transaction)
      .whereIn('attachments.id', uniqueIds)
      .whereNotIn('securityStatus', UNUSABLE)
      .whereNull('deletedAt')
      .where(allowed => {
        allowed.where({ userId })
        if (storyId) {
          allowed.orWhereExists(this.attachmentDAO.knex()('story_attachments')
            .where({ storyId }).whereRaw('"attachmentId" = attachments.id'))
        }
      })
    if (attachments.length !== uniqueIds.length) {
      throw fail(errorCodes.VALIDATION_FAILED, 'One or more attachment IDs are invalid')
    }
    return attachments
  }

  /** Deletes a replaced profile image, unless a story uses it as well */
  async removeProfileImage (attachmentId, userId) {
    const [removed] = await this.attachmentDAO.query()
      .delete()
      .where({ id: attachmentId, userId, category: 'profile_image' })
      .whereNotExists(this.attachmentDAO.knex()('story_attachments').whereRaw('"attachmentId" = attachments.id'))
      .returning('*')
    if (removed) await this.removeObjects([removed.path])
  }

  /** Deletes uploads that were never completed, or were rejected, a day after their last change */
  async removeAbandonedUploads () {
    const abandoned = await this.attachmentDAO.query()
      .delete()
      .whereIn('securityStatus', UNFINISHED)
      .where('updatedAt', '<', new Date(Date.now() - ABANDONED_AFTER).toISOString())
      .returning('*')
    for (const attachment of abandoned) {
      await this.removeObjects([uploadKeyOf(attachment), attachment.path])
    }
    return abandoned.length
  }

  /** A file that stays behind wastes space, but must not fail the request */
  async removeObjects (keys) {
    for (const key of keys) {
      await this.storage.remove(key).catch(error =>
        this.logger.warn('Could not delete a file from storage', { key, error: error.message || error.name }))
    }
  }
}

module.exports = AttachmentService
