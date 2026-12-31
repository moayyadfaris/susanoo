const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const AuthModel = require('models/AuthModel')
const { getUserService, getAuthService } = require('../../../../services')

class ConfirmRegistrationOTPHandler extends BaseHandler {
  static get accessTag () {
    return 'users:confirm-otp'
  }

  static get validationRules () {
    return {
      body: {
        code: new RequestRule(UserModel.schema.confirmRegisterCode, { required: true }),
        email: new RequestRule(UserModel.schema.email, { required: true }),
        fingerprint: new RequestRule(AuthModel.schema.fingerprint, { required: true })
      }
    }
  }

  static async run (ctx) {
    const { email, code, fingerprint } = ctx.body
    const user = await getUserService().confirmRegistrationCode(email, code)
    const session = await getAuthService().sessionLifecycle.createSession(user, {
      fingerprint,
      ip: ctx.ip,
      userAgent: ctx.userAgent
    })

    return this.result({
      data: {
        userId: user.id,
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        confirmed: true
      }
    })
  }
}

module.exports = ConfirmRegistrationOTPHandler
