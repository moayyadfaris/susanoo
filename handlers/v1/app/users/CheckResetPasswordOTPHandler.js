const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class CheckResetPasswordOTPHandler extends BaseHandler {
  static get accessTag () {
    return 'users:check-reset-password-otp'
  }

  static get validationRules () {
    return {
      body: {
        email_or_mobile_number: new RequestRule(UserModel.schema.emailOrMobileNumber, { required: true }),
        code: new RequestRule(UserModel.schema.resetPasswordCode, { required: true })
      }
    }
  }

  static async run (ctx) {
    const setPasswordToken = await getUserService().checkPasswordResetCode(ctx.body.email_or_mobile_number, ctx.body.code)
    return this.result({
      data: { setPasswordToken },
      message: 'Check reset OTP process was successfully applied'
    })
  }
}

module.exports = CheckResetPasswordOTPHandler
