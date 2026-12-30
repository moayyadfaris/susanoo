const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const StoryAttachmentModel = require('models/StoryAttachmentModel')
const { getAttachmentService } = require('services')

/**
 * Usage: POST /api/v1/attachments/uploads/{attachmentId}/complete
 */
class CompleteUploadHandler extends BaseHandler {
  static get accessTag () {
    return 'attachments:create'
  }

  static get validationRules () {
    return {
      params: {
        id: new RequestRule(StoryAttachmentModel.schema.attachmentId, { required: true })
      }
    }
  }

  static async run ({ currentUser, params }) {
    const data = await getAttachmentService().completeUpload({
      userId: currentUser.id,
      attachmentId: Number(params.id)
    })
    return this.success(data, 'Attachment uploaded')
  }
}

module.exports = CompleteUploadHandler
