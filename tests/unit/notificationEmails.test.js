const { expect } = require('chai')
const ResetPasswordEmail = require('notifications/ResetPasswordEmail')
const WelcomeEmail = require('notifications/WelcomeEmail')

describe('notification emails', () => {
  for (const lang of ['en', 'ar']) {
    it(`renders welcome and reset emails for language "${lang}"`, () => {
      const data = { to: 'someone@example.com', code: '123456', name: 'Someone', lang }
      for (const Email of [WelcomeEmail, ResetPasswordEmail]) {
        const { text } = new Email(data)
        expect(text).to.include('123456')
        expect(text).to.not.match(/\{(code|user\.\w+|logo_path)\}/)
      }
    })
  }
})
