const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class ChangeEmailHandler extends BaseHandler {
  static get accessTag () {
    return 'users:change-email'
  }

  static get validationRules () {
    return {
      body: {
        newEmail: new RequestRule(UserModel.schema.email, { required: true })
      }
    }
  }

  static async run (ctx) {
    const { newEmail } = ctx.body
    await getUserService().requestEmailChange({ userId: ctx.currentUser.id, email: newEmail })
    return this.result({ message: `User requested change email to ${newEmail}!` })
  }
}

module.exports = ChangeEmailHandler
