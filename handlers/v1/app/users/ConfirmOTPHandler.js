const { RequestRule, Rule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class ConfirmOTPHandler extends BaseHandler {
  static get accessTag () {
    return 'users:current-confirm-otp'
  }

  static get validationRules () {
    return {
      body: {
        code: new RequestRule(UserModel.schema.confirmRegisterCode, { required: true }),
        type: new RequestRule(new Rule({
          validator: v => (typeof v === 'string') && ['EMAIL', 'MOBILE_NUMBER'].includes(v),
          description: 'string; EMAIL, MOBILE_NUMBER'
        }), { required: true })
      }
    }
  }

  static async run (ctx) {
    const request = { userId: ctx.currentUser.id, code: ctx.body.code }
    if (ctx.body.type === 'EMAIL') await getUserService().confirmEmailChange(request)
    else await getUserService().confirmMobileNumberChange(request)
    return this.result({ message: 'OTP confirmed!' })
  }
}

module.exports = ConfirmOTPHandler
