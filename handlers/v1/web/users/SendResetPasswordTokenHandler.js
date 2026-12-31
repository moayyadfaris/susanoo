const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class SendResetPasswordTokenHandler extends BaseHandler {
  static get accessTag () {
    return 'web#users:send-reset-password-token'
  }

  static get validationRules () {
    return {
      body: {
        email: new RequestRule(UserModel.schema.email, { required: true })
      }
    }
  }

  static async run (ctx) {
    // Never return the token: only the owner of the mailbox may receive it
    await getUserService().sendPasswordResetLink(ctx.body.email)
    return this.result({ message: 'Reset password email sent' })
  }
}

module.exports = SendResetPasswordTokenHandler
