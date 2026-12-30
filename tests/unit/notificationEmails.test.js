const { expect } = require('chai')
const sinon = require('sinon')
const config = require('config')
const UserDAO = require('database/dao/UserDAO')
const { notificationClient } = require('handlers/RootProvider')
const { makeUpdateTokenHelper } = require('helpers').authHelpers
const SendVerifyOTPHandler = require('handlers/v1/app/users/SendVerifyOTPHandler')
const ResetPasswordEmail = require('notifications/ResetPasswordEmail')
const WelcomeEmail = require('notifications/WelcomeEmail')

describe('notification emails', () => {
  afterEach(() => sinon.restore())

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

  it('send-verify-otp queues a payload the welcome email accepts', async () => {
    const user = {
      id: '86148480-f4b2-11e9-802a-5aa538984bd8',
      name: 'Someone',
      email: 'someone@example.com',
      mobileNumber: '962795974021',
      preferredLanguage: null
    }
    user.updateToken = await makeUpdateTokenHelper(user)
    sinon.stub(UserDAO, 'baseGetById').resolves(user)
    sinon.stub(UserDAO, 'baseUpdate').resolves(user)
    const enqueue = sinon.stub(notificationClient, 'enqueue').resolves()

    await SendVerifyOTPHandler.run({ body: { mobileNumber: user.mobileNumber, updateToken: user.updateToken } })

    const { type, ...data } = enqueue.firstCall.args[0]
    expect(type).to.equal(config.notificationType.createUser)
    expect(new WelcomeEmail(data).to).to.equal(user.email)
  })
})
