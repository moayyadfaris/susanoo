const { RequestRule, Rule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const { notificationClient } = require('handlers/RootProvider')
const UserDAO = require('database/dao/UserDAO')
const { makeConfirmOTPHelper } = require('helpers').authHelpers
const { notificationType } = require('config')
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
    const { currentUser } = ctx
    if (ctx.body.type === 'MOBILE_NUMBER') {
      await getUserService().resendMobileNumberCode({ userId: currentUser.id })
      return this.result({ message: 'OTP code sent' })
    }

    const user = await UserDAO.baseGetById(currentUser.id)
    const verifyCode = await makeConfirmOTPHelper(user.email)

    await notificationClient.enqueue({ type: notificationType.changeEmail, to: user.newEmail, code: verifyCode, name: user.name })
    return this.result({ message: 'OTP code sent' })
  }
}

module.exports = ResendOTPHandler
