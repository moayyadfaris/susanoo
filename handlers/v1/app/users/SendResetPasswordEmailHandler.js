const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class SendResetPasswordEmailHandler extends BaseHandler {
  static get accessTag () {
    return 'users:send-reset-password-email'
  }

  static get validationRules () {
    return {
      body: {
        email: new RequestRule(UserModel.schema.email, { required: true })
      }
    }
  }

  static async run (ctx) {
    await getUserService().sendPasswordResetLink(ctx.body.email)
    return this.result({ message: 'Reset password email delivered' })
  }
}

module.exports = SendResetPasswordEmailHandler
