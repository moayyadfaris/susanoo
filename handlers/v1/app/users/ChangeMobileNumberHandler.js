const { RequestRule } = require('backend-core')
const BaseHandler = require('handlers/BaseHandler')
const UserModel = require('models/UserModel')
const { getUserService } = require('../../../../services')

class ChangeMobileNumberHandler extends BaseHandler {
  static get accessTag () {
    return 'users:change-mobile-number'
  }

  static get validationRules () {
    return {
      body: {
        newMobileNumber: new RequestRule(UserModel.schema.mobileNumber, { required: true }),
        newMobileCountryId: new RequestRule(UserModel.schema.mobileCountryId, { required: true })
      }
    }
  }

  static async run (ctx) {
    const { newMobileNumber, newMobileCountryId } = ctx.body
    await getUserService().requestMobileNumberChange({
      userId: ctx.currentUser.id,
      mobileNumber: newMobileNumber,
      countryId: newMobileCountryId
    })
    return this.result({ message: 'A code was sent to the new mobile number' })
  }
}

module.exports = ChangeMobileNumberHandler
