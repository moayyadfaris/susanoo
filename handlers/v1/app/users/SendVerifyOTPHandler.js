const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class SendVerifyOTPHandler extends BaseHandler {
  static get accessTag () {
    return 'users:send-verify-otp'
  }

  static get validationRules () {
    return {
      body: {
        mobileNumber: new RequestRule(UserModel.schema.mobileNumber, { required: true }),
        updateToken: new RequestRule(UserModel.schema.updateToken, { required: true })
      }
    }
  }

  static async run (ctx) {
    await getUserService().resendRegistrationCode(ctx.body)
    return this.result({ message: 'Verify code delivered' })
  }
}

module.exports = SendVerifyOTPHandler
