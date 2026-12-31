const { expect } = require('chai')
const axios = require('axios')
const Knex = require('knex')
const config = require('config')
const predictableCodes = require('tests/helpers/predictableCodes')
const { startFakeSmtpServer } = require('tests/helpers/fakeSmtpServer')
const { startFakeTwilio } = require('tests/helpers/fakeTwilio')
const { startProcess, stopProcess } = require('tests/helpers/processes')
const { makePasswordHashHelper, makeResetPasswordTokenHelper } = require('helpers').authHelpers

const TEST_PORT = process.env.TEST_APP_PORT || '4109'
const API = `http://127.0.0.1:${TEST_PORT}/api/v1`
const QUEUE = `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || 6379}/14`
const PASSWORD = 'Codes@Test123'
const NEW_PASSWORD = 'Changed@Test456'
const http = axios.create({ validateStatus: () => true })

describe('Verification codes', function () {
  this.timeout(60000)

  const suffix = Date.now()
  let smtp, twilio, server, consumer, knex
  let created = 0

  before(async () => {
    ;[smtp, twilio] = await Promise.all([startFakeSmtpServer(), startFakeTwilio()])
    knex = Knex({ client: 'pg', connection: { ...config.knex.connection } })
    const env = {
      QUEUE_REDIS_HOST: QUEUE,
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtp.port),
      SMTP_USERNAME: 'test-user',
      SMTP_PASSWORD: 'test-password'
    }
    ;[server, consumer] = await Promise.all([
      startProcess('main.js', { ...env, APP_PORT: TEST_PORT, APP_HOST: '127.0.0.1', RATE_LIMIT_MAX_TRIES: '1000' }, 'Server started successfully'),
      startProcess('consumers/notifications-consumer.js', { ...env, ...twilio.env })
    ])
  })

  after(async () => {
    await Promise.all([stopProcess(server), stopProcess(consumer)])
    if (knex) {
      await knex('users').where('email', 'like', `codes-${suffix}-%`).del()
      await knex.destroy()
    }
    await Promise.all([smtp?.close(), twilio?.close()])
  })

  const nextEmail = () => `codes-${suffix}-${created++}@example.com`
  const nextNumber = () => `96279${String(suffix).slice(-5)}${String(created++).padStart(2, '0')}`
  const row = user => knex('users').where({ id: user.id }).first()
  const post = (route, body, headers) => http.post(`${API}${route}`, body, { headers })
  const login = (email, password) => post('/web/auth/login', { email, password, fingerprint: 'codes-test' })
  const ok = response => expect(response.status, JSON.stringify(response.data)).to.equal(200)

  async function createUser (extra = {}) {
    const [user] = await knex('users').insert({
      name: 'Codes test',
      role: 'ROLE_USER',
      email: nextEmail(),
      mobileNumber: nextNumber(),
      passwordHash: await makePasswordHashHelper(PASSWORD),
      isVerified: true,
      countryId: 108,
      ...extra
    }).returning('*')
    return user
  }

  async function signIn (user) {
    const { data } = await login(user.email, PASSWORD)
    expect(data.success, JSON.stringify(data)).to.equal(true)
    return { Authorization: `Bearer ${data.data.accessToken}` }
  }

  // The nth email to this address that matches the pattern
  async function emailed (email, pattern, count = 1) {
    for (let i = 0; i < 100; i++) {
      const found = smtp.messages
        .filter(message => message.includes(`To: ${email}`))
        .map(message => message.replace(/=\r\n/g, '').replace(/=3D/g, '=').split('\r\n\r\n').slice(1).join('\n').match(pattern))
        .filter(Boolean)
      if (found.length >= count) return found[count - 1][1]
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw new Error(`No email ${count} to ${email}`)
  }
  const RESET_CODE = />\s*(\d{6})\s*</
  const RESET_LINK = /\?token=([\w-]+\.[\w-]+\.[\w-]+)/
  const WELCOME_CODE = />\s*(\d{4,})\s*</
  const CHANGE_CODE = /code: (\d+)/

  describe('password reset', () => {
    const send = identifier => post('/users/send-reset-password-otp', { email_or_mobile_number: identifier })
    const check = (identifier, code) => post('/users/check-reset-password-otp', { email_or_mobile_number: identifier, code })
    const reset = (resetPasswordToken, password = NEW_PASSWORD, area = '') =>
      post(`${area}/users/reset-password`, { resetPasswordToken, password })

    it('refuses codes calculated from the email address', async () => {
      const user = await createUser()
      for (const requested of [false, true]) {
        if (requested) ok(await send(user.email))
        for (const digits of [4, 6]) {
          for (const guess of predictableCodes(user.email, digits)) {
            expect((await check(user.email, guess)).status).to.equal(401)
          }
        }
      }
      expect((await row(user)).resetPasswordToken).to.equal(null)
    })

    it('changes the password with an emailed code, once, and signs out everywhere', async () => {
      const user = await createUser()
      const headers = await signIn(user)
      ok(await send(user.email))
      const code = await emailed(user.email, RESET_CODE)
      const response = await check(user.email, code)
      ok(response)
      expect((await check(user.email, code)).status).to.equal(401)

      const token = response.data.data.setPasswordToken
      expect((await row(user)).resetPasswordToken).to.be.a('string').and.not.equal(token)
      ok(await reset(token))
      expect((await login(user.email, PASSWORD)).status).to.equal(403)
      ok(await login(user.email, NEW_PASSWORD))
      expect((await http.get(`${API}/users/current`, { headers })).status).to.equal(401)
      expect((await reset(token)).status).to.equal(401)
    })

    it('changes the password with a code sent by SMS', async () => {
      const user = await createUser()
      ok(await send(user.mobileNumber))
      let message
      for (let i = 0; i < 100 && !message; i++) {
        await new Promise(resolve => setTimeout(resolve, 50))
        message = twilio.messages.find(({ to }) => to === `+${user.mobileNumber}`)
      }
      const response = await check(user.mobileNumber, message.text.match(/\d{6}/)[0])
      ok(response)
      ok(await reset(response.data.data.setPasswordToken))
      ok(await login(user.email, NEW_PASSWORD))
    })

    it('changes the password with the emailed link, in the app and on the web', async () => {
      for (const [area, route] of [['', 'send-reset-password-email'], ['/web', 'send-reset-password-token']]) {
        const user = await createUser()
        ok(await post(`${area}/users/${route}`, { email: user.email }))
        const token = await emailed(user.email, RESET_LINK)
        ok(await post('/web/users/confirm-reset-password', { resetPasswordToken: token }))
        ok(await reset(token, NEW_PASSWORD, area))
        ok(await login(user.email, NEW_PASSWORD))
        expect((await post('/web/users/confirm-reset-password', { resetPasswordToken: token })).status).to.equal(401)
      }
    })

    it('refuses tokens issued by earlier versions', async () => {
      const user = await createUser()
      const resetPasswordToken = await makeResetPasswordTokenHelper(user)
      await knex('users').where({ id: user.id }).update({ resetPasswordToken })
      for (const area of ['', '/web']) expect((await reset(resetPasswordToken, NEW_PASSWORD, area)).status).to.equal(401)
      ok(await login(user.email, PASSWORD))
    })
  })

  describe('registration', () => {
    const confirm = (email, code) => post('/users/confirm-otp', { email, code, fingerprint: 'codes-test' })
    async function register () {
      const body = { name: 'Codes test', email: nextEmail(), mobileNumber: nextNumber(), countryId: 108, password: PASSWORD }
      const response = await post('/users', body)
      ok(response)
      return { ...body, ...response.data.data, mobileNumber: body.mobileNumber }
    }

    it('verifies the account only with the emailed code, and signs in', async () => {
      const user = await register()
      const code = await emailed(user.email, WELCOME_CODE)
      for (const guess of predictableCodes(user.email)) {
        if (guess !== code) expect((await confirm(user.email, guess)).status).to.equal(401)
      }
      expect((await row(user)).isVerified).to.equal(false)

      const response = await confirm(user.email, code)
      ok(response)
      expect((await row(user)).isVerified).to.equal(true)
      const headers = { Authorization: `Bearer ${response.data.data.accessToken}` }
      ok(await http.get(`${API}/users/current`, { headers }))
      expect((await confirm(user.email, code)).status).to.equal(409)
    })

    it('sends a new code on request, until the account is verified', async () => {
      const user = await register()
      const { updateToken } = user.verification
      const resend = mobileNumber => post('/users/send-verify-otp', { mobileNumber, updateToken })
      const mobileNumber = nextNumber()
      const oldCode = await emailed(user.email, WELCOME_CODE)
      ok(await resend(mobileNumber))
      const code = await emailed(user.email, WELCOME_CODE, 2)
      if (oldCode !== code) expect((await confirm(user.email, oldCode)).status).to.equal(401)
      expect((await row(user)).mobileNumber).to.equal(mobileNumber)

      await knex('users').where({ id: user.id }).update({ isVerified: true })
      expect((await resend(nextNumber())).status).to.equal(401)
      expect((await row(user)).mobileNumber).to.equal(mobileNumber)
    })

    it('does not sign in a disabled account', async () => {
      const user = await register()
      await knex('users').where({ id: user.id }).update({ isActive: false })
      expect((await confirm(user.email, await emailed(user.email, WELCOME_CODE))).status).to.equal(403)
      expect(await knex('sessions').where({ userId: user.id })).to.have.lengthOf(0)
    })

    it('confirms the registration with the emailed link', async () => {
      const user = await register()
      const { emailConfirmToken } = await row(user)
      ok(await post('/users/confirm-email', { emailConfirmToken }))
      expect((await row(user)).isVerified).to.equal(true)
    })
  })

  describe('email change', () => {
    const change = (newEmail, headers) => post('/users/current/change-email', { newEmail }, headers)
    const confirm = (code, headers) => post('/users/current/confirm-otp', { type: 'EMAIL', code }, headers)

    it('changes the address with the code sent to the new one', async () => {
      const user = await createUser()
      const headers = await signIn(user)
      const newEmail = nextEmail()
      ok(await change(newEmail, headers))
      const code = await emailed(newEmail, CHANGE_CODE)
      for (const guess of predictableCodes(user.email)) {
        if (guess !== code) expect((await confirm(guess, headers)).status).to.equal(401)
      }
      expect((await row(user)).email).to.equal(user.email)

      ok(await post('/users/current/resend-otp', { type: 'EMAIL' }, headers))
      ok(await confirm(await emailed(newEmail, CHANGE_CODE, 2), headers))
      expect(await row(user)).to.include({ email: newEmail, newEmail: null })
      ok(await login(newEmail, PASSWORD))
    })

    it('refuses the code after the change is cancelled', async () => {
      const user = await createUser()
      const headers = await signIn(user)
      const newEmail = nextEmail()
      ok(await change(newEmail, headers))
      const code = await emailed(newEmail, CHANGE_CODE)
      ok(await post('/users/cancel-email-changing', {}, headers))
      expect((await confirm(code, headers)).status).to.equal(401)
      expect((await post('/users/current/resend-otp', { type: 'EMAIL' }, headers)).status).to.equal(400)
      expect((await row(user)).email).to.equal(user.email)
    })

    it('does not accept a registration link as proof of the new address', async () => {
      const user = await createUser()
      const headers = await signIn(user)
      const emailConfirmToken = await require('helpers').authHelpers.makeEmailConfirmTokenHelper(user)
      await knex('users').where({ id: user.id }).update({ emailConfirmToken })
      ok(await change(nextEmail(), headers))
      await post('/users/confirm-email', { emailConfirmToken })
      expect((await row(user)).email).to.equal(user.email)
    })
  })
})
