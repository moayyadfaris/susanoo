const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class SendResetPasswordOTPHandler extends BaseHandler {
  static get accessTag () {
    return 'users:send-reset-password-otp'
  }

  static get validationRules () {
    return {
      body: {
        email_or_mobile_number: new RequestRule(UserModel.schema.emailOrMobileNumber, { required: true })
      }
    }
  }

  static async run (ctx) {
    await getUserService().sendPasswordResetCode(ctx.body.email_or_mobile_number)
    return this.result({ message: 'Reset password otp delivered' })
  }
}

module.exports = SendResetPasswordOTPHandler
