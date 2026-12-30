const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const AttachmentModel = require('models/AttachmentModel')
const { getAttachmentService } = require('services')

/**
 * Usage: POST /api/v1/attachments/uploads
 */
class StartUploadHandler extends BaseHandler {
  static get accessTag () {
    return 'attachments:create'
  }

  static get validationRules () {
    return {
      body: {
        originalName: new RequestRule(AttachmentModel.schema.originalName, { required: true }),
        mimeType: new RequestRule(AttachmentModel.schema.mimeType, { required: true }),
        size: new RequestRule(AttachmentModel.schema.size, { required: true }),
        category: new RequestRule(AttachmentModel.schema.category, { required: false })
      }
    }
  }

  static async run ({ currentUser, body }) {
    const data = await getAttachmentService().startUpload({
      userId: currentUser.id,
      originalName: body.originalName,
      mimeType: body.mimeType,
      size: Number(body.size),
      category: body.category
    })
    return this.success(data, 'Upload the file, then complete the upload')
  }
}

module.exports = StartUploadHandler
