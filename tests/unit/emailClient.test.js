const { expect } = require('chai')
const { EmailClient } = require('clients')
const logger = require('util/logger')
const { startFakeSmtpServer } = require('tests/helpers/fakeSmtpServer')

describe('EmailClient', () => {
  let smtp
  let client

  before(async () => {
    smtp = await startFakeSmtpServer()
    client = new EmailClient({
      username: 'user',
      password: 'password',
      host: '127.0.0.1',
      port: smtp.port,
      from: 'Susanoo Team <noreply@susanoo.dev>',
      logger
    })
  })

  after(() => smtp.close())

  it('delivers an HTML message from the default sender', async () => {
    await client.send({ to: 'someone@example.com', subject: 'Hello', text: '<b>Hi</b>' })
    expect(smtp.messages).to.have.lengthOf(1)
    expect(smtp.messages[0]).to.match(/^From: Susanoo Team <noreply@susanoo\.dev>/m)
    expect(smtp.messages[0]).to.match(/^To: someone@example\.com/m)
    expect(smtp.messages[0]).to.match(/^Content-Type: text\/html/m)
    expect(smtp.messages[0]).to.include('<b>Hi</b>')
  })

  it('rejects when the server refuses the recipient', async () => {
    const error = await client.send({ to: 'reject@example.com', subject: 'Hello', text: 'Hi' }).catch(e => e)
    expect(error).to.be.instanceOf(Error)
    expect(error.code).to.equal('EENVELOPE')
  })
})
