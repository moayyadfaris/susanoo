const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class RemoveUserHandler extends BaseHandler {
  static get accessTag () {
    return 'users:remove'
  }

  static get validationRules () {
    return {
      params: {
        id: new RequestRule(UserModel.schema.id, { required: true })
      },
      query: {}
    }
  }

  static async run (ctx) {
    const data = await getUserService().removeUser({ userId: ctx.params.id, currentUser: ctx.currentUser })
    return this.result({ message: 'User deleted', data })
  }
}

module.exports = RemoveUserHandler
