const { assert } = require('backend-core')

const UserModel = require('../models/UserModel')
const { app } = require('config')

class ChangeMobileNumberSMS {
  constructor ({ to, code } = {}) {
    assert.object(arguments[0], { required: true })
    assert.validate(to, UserModel.schema.mobileNumber, { required: true })
    assert.validate(code, UserModel.schema.code, { required: true })

    this.to = to
    this.text = `${code} is your code to confirm this mobile number for your ${app.name} account. Do not share it with anyone.`
  }
}

module.exports = ChangeMobileNumberSMS
