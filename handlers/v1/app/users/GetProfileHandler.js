const BaseHandler = require('handlers/BaseHandler')
const UserDAO = require('database/dao/UserDAO')

class GetProfileHandler extends BaseHandler {
  static get accessTag () {
    return 'users:profile'
  }

  static async run (ctx) {
    const { currentUser } = ctx
    const data = await UserDAO.getUserById(currentUser.id, '[profileImage]')

    if (data.profileImage) {
      data['profileImage'] = data.profileImage.fullPath()
    } else {
      data['profileImage'] = null
    }

    delete data.email
    delete data.mobileNumber
    delete data.isVerified
    delete data.countryId

    return this.result({ data })
  }
}

module.exports = GetProfileHandler
