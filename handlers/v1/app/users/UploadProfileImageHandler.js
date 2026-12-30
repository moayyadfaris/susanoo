const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const StoryAttachmentModel = require('models/StoryAttachmentModel')
const { getUserService } = require('services')

/**
 * Usage: POST /api/v1/users/current/profile-image { "attachmentId": 1 }
 */
class UploadProfileImageHandler extends BaseHandler {
  static get accessTag () {
    return 'users:upload-profile-image'
  }

  static get validationRules () {
    return {
      body: {
        attachmentId: new RequestRule(StoryAttachmentModel.schema.attachmentId, { required: true })
      }
    }
  }

  static async run ({ currentUser, body }) {
    const data = await getUserService().setProfileImage({
      userId: currentUser.id,
      attachmentId: Number(body.attachmentId)
    })
    return this.success(data, 'Profile image updated')
  }
}

module.exports = UploadProfileImageHandler
