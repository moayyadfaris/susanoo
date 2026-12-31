const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class ConfirmResetPasswordTokenHandler extends BaseHandler {
  static get accessTag () {
    return 'web#users:confirm-reset-password'
  }

  static get validationRules () {
    return {
      body: {
        resetPasswordToken: new RequestRule(UserModel.schema.resetPasswordToken, { required: true })
      }
    }
  }

  static async run (ctx) {
    await getUserService().checkPasswordResetToken(ctx.body.resetPasswordToken)
    return this.result({ message: 'Reset password valid' })
  }
}

module.exports = ConfirmResetPasswordTokenHandler
