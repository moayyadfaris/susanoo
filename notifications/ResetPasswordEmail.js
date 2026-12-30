const { assert } = require('backend-core')

const UserModel = require('../models/UserModel')
const { app } = require('config')
const loadTemplate = require('./loadTemplate')

class ResetPasswordEmail {
  constructor ({ to, code, name, lang } = {}) {
    assert.object(arguments[0], { required: true })
    assert.validate(to, UserModel.schema.email, { required: true })
    assert.validate(name, UserModel.schema.name, { required: true })
    assert.validate(code, UserModel.schema.code, { required: true })
    assert.validate(lang, UserModel.schema.preferredLanguage, { required: true })

    this.to = to
    this.subject = 'Reset Your Susanoo Password'
    this.text = loadTemplate('reset-password-mail-shot', lang)
      .replace('{code}', code)
      .replace('{app.name}', app.name)
      .replace('{user.name}', name)
      .replace('{logo_path}', app.url + '/white_logo.png')
  }
}

module.exports = ResetPasswordEmail
