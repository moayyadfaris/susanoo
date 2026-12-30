const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const { notificationClient } = require('handlers/RootProvider')
const UserDAO = require('database/dao/UserDAO')
const UserModel = require('models/UserModel')
const { makeResetPasswordTokenHelper } = require('helpers').authHelpers
const { notificationType } = require('config')

/**
 * 1) get email from body request
 * 2) find user in DB by email
 * 3) generate and store resetPasswordToken to DB
 * 4) send reset email
 */
class SendResetPasswordEmailHandler extends BaseHandler {
  static get accessTag () {
    return 'users:send-reset-password-email'
  }

  static get validationRules () {
    return {
      body: {
        email: new RequestRule(UserModel.schema.email, { required: true })
      }
    }
  }

  static async run (ctx) {
    const user = await UserDAO.getByEmail(ctx.body.email)
    const resetPasswordToken = await makeResetPasswordTokenHelper(user)
    await UserDAO.baseUpdate(user.id, { resetPasswordToken })

    await notificationClient.enqueue({ type: notificationType.resetPasswordEmailAdmin, to: user.email, token: resetPasswordToken, name: user.name })

    return this.result({ message: 'Reset password email delivered' })
  }
}

module.exports = SendResetPasswordEmailHandler
