const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class ResetPasswordHandler extends BaseHandler {
  static get accessTag () {
    return 'web#users:reset-password'
  }

  static get validationRules () {
    return {
      body: {
        resetPasswordToken: new RequestRule(UserModel.schema.resetPasswordToken, { required: true }),
        password: new RequestRule(UserModel.schema.passwordHash, { required: true })
      }
    }
  }

  static async run (ctx) {
    await getUserService().resetPassword(ctx.body.resetPasswordToken, ctx.body.password)
    return this.result({ message: 'Reset password process was successfully applied' })
  }
}

module.exports = ResetPasswordHandler
