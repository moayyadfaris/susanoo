const { RequestRule, Rule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const { getUserService } = require('../../../../services')

class ResendOTPHandler extends BaseHandler {
  static get accessTag () {
    return 'users:resend-otp'
  }

  static get validationRules () {
    return {
      body: {
        type: new RequestRule(new Rule({
          validator: v => (typeof v === 'string') && ['EMAIL', 'MOBILE_NUMBER'].includes(v),
          description: 'string; EMAIL, MOBILE_NUMBER'
        }), { required: true })
      }
    }
  }

  static async run (ctx) {
    const request = { userId: ctx.currentUser.id }
    if (ctx.body.type === 'EMAIL') await getUserService().resendEmailChangeCode(request)
    else await getUserService().resendMobileNumberCode(request)
    return this.result({ message: 'OTP code sent' })
  }
}

module.exports = ResendOTPHandler
