const AttachmentService = require('./AttachmentService')
const { InvalidImageError, hasHiddenData, isProcessable, processImage } = require('./imageProcessor')
const { detectType } = require('./fileContent')

const BATCH_SIZE = 100

/**
 * Processes images that were uploaded before uploads were processed: removes hidden data and
 * creates thumbnails. Finished images are recognised by their metadata, so this can be repeated.
 * @param {AttachmentService} service
 * @param {object} options
 * @param {boolean} [options.apply] - without it, nothing is changed
 * @param {function} [options.onResult] - called with { id, path, result, hiddenData, reason } for every image;
 *   the result is cleaned, skipped (cannot be processed) or failed (try again)
 * @returns {Promise<{ cleaned: number, hiddenData: number, skipped: number, failed: number }>}
 */
async function cleanOldImages (service, { apply = false, onResult = () => {} } = {}) {
  const totals = { cleaned: 0, hiddenData: 0, skipped: 0, failed: 0 }
  let lastId = 0
  for (;;) {
    // Plain rows: the DAO would sign links for each of them
    const images = await service.attachmentDAO.knex()('attachments')
      .select('id', 'path', 'mimeType', 'metadata')
      .where('id', '>', lastId)
      .where('mimeType', 'ilike', 'image/%')
      .whereNotIn('securityStatus', AttachmentService.UNFINISHED)
      .whereRaw('jsonb_typeof("metadata"->\'thumbnails\') is distinct from \'array\'')
      .orderBy('id')
      .limit(BATCH_SIZE)
    if (!images.length) return totals

    for (const image of images) {
      const outcome = await cleanImage(service, image, apply).catch(error =>
        ({ result: 'failed', reason: error.message || error.name }))
      totals[outcome.result]++
      if (outcome.hiddenData) totals.hiddenData++
      onResult({ id: image.id, path: image.path, ...outcome })
    }
    lastId = images.at(-1).id
  }
}

async function cleanImage (service, { id, path, metadata }, apply) {
  const stored = await service.storage.stat(path)
  if (!stored) return { result: 'skipped', reason: 'The file does not exist' }
  const file = await service.storage.read(path, stored.etag)

  // Earlier versions did not compare the content with the declared type
  const mimeType = await detectType(file)
  if (!isProcessable(mimeType)) return { result: 'skipped', reason: `Cannot process ${mimeType || 'unknown content'}` }

  let processed, hiddenData
  try {
    processed = await processImage(file, mimeType, service.s3.thumbnailSizes)
    hiddenData = await hasHiddenData(file)
  } catch (error) {
    if (!(error instanceof InvalidImageError)) throw error
    return { result: 'skipped', reason: error.message }
  }

  if (apply) {
    const changes = await service.writeImage(path, mimeType, processed)
    const updated = await service.attachmentDAO.query()
      .patch({ size: changes.size, mimeType, metadata: { ...metadata, ...changes.metadata } })
      .where({ id })
    // Deleted in the meantime: do not bring the files back
    if (!updated) {
      await service.removeObjects(service.objectKeysOf({ path, mimeType, metadata: changes.metadata }))
      return { result: 'skipped', reason: 'Deleted while it was being cleaned' }
    }
  }
  return { result: 'cleaned', hiddenData }
}

module.exports = cleanOldImages
