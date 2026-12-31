const BaseHandler = require('handlers/BaseHandler')
const { getUserService } = require('../../../../services')

class CancelEmailChangingHandler extends BaseHandler {
  static get accessTag () {
    return 'users:cancel-email-changing'
  }

  static async run (ctx) {
    await getUserService().cancelEmailChange({ userId: ctx.currentUser.id })
    return this.result({ message: 'Email changing canceled!' })
  }
}

module.exports = CancelEmailChangingHandler
