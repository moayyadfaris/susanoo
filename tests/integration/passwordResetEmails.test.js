const { expect } = require('chai')
const axios = require('axios')
const { startFakeSmtpServer } = require('tests/helpers/fakeSmtpServer')
const { startProcess, stopProcess } = require('tests/helpers/processes')

const TEST_PORT = process.env.TEST_APP_PORT || '4104'
const TEST_EMAIL = process.env.TEST_EMAIL || 'admin@susano.dev'
const REDIS_URL = `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || 6379}/14`
const API = `http://127.0.0.1:${TEST_PORT}/api/v1`

describe('Password reset emails', function () {
  this.timeout(60000)

  let smtp, server, consumer

  before(async () => {
    smtp = await startFakeSmtpServer()
    const env = {
      QUEUE_REDIS_HOST: REDIS_URL,
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtp.port),
      SMTP_USERNAME: 'test-user',
      SMTP_PASSWORD: 'test-password'
    }
    ;[server, consumer] = await Promise.all([
      startProcess('main.js', { ...env, APP_PORT: TEST_PORT, APP_HOST: '127.0.0.1' }, 'Server started successfully'),
      startProcess('consumers/notifications-consumer.js', env)
    ])
  })

  after(async () => {
    await Promise.all([stopProcess(server), stopProcess(consumer)])
    await smtp.close()
  })

  async function nextMessage (request) {
    const count = smtp.messages.length
    const response = await request()
    const deadline = Date.now() + 10000
    while (smtp.messages.length === count) {
      if (Date.now() > deadline) throw new Error('No email arrived')
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    // Undo quoted-printable encoding
    const message = smtp.messages[count].replace(/=\r\n/g, '').replace(/=3D/g, '=')
    return { response, message }
  }

  it('app: emails a link containing the reset token', async () => {
    const { response, message } = await nextMessage(() =>
      axios.post(`${API}/users/send-reset-password-email`, { email: TEST_EMAIL }))
    expect(response.status).to.equal(200)
    expect(message).to.match(/\?token=[\w-]+\.[\w-]+\.[\w-]+/)
  })

  it('app: emails a one-time code', async () => {
    const { response, message } = await nextMessage(() =>
      axios.post(`${API}/users/send-reset-password-otp`, { email_or_mobile_number: TEST_EMAIL }))
    expect(response.status).to.equal(200)
    expect(message).to.include(`To: ${TEST_EMAIL}`)
    expect(message).to.not.include('{code}')
  })

  it('web: emails the token and never returns it to the caller', async () => {
    const { response, message } = await nextMessage(() =>
      axios.post(`${API}/web/users/send-reset-password-token`, { email: TEST_EMAIL }))
    const token = message.match(/\?token=([\w-]+\.[\w-]+\.[\w-]+)/)[1]
    expect(JSON.stringify(response.data)).to.not.include(token)
    expect(response.data).to.not.have.nested.property('data.resetPasswordToken')
  })
})
