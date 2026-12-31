const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class RestoreUserHandler extends BaseHandler {
  static get accessTag () {
    return 'users:restore'
  }

  static get validationRules () {
    return {
      params: {
        id: new RequestRule(UserModel.schema.id, { required: true })
      }
    }
  }

  static async run (ctx) {
    const data = await getUserService().restoreUser({ userId: ctx.params.id, currentUser: ctx.currentUser })
    return this.result({ message: 'User restored', data })
  }
}

module.exports = RestoreUserHandler
