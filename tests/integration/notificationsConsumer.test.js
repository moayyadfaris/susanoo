const { expect } = require('chai')
const { spawn } = require('child_process')
const path = require('path')
const Queue = require('bull')
const { startFakeSmtpServer } = require('tests/helpers/fakeSmtpServer')

const ROOT = path.join(__dirname, '..', '..')
// Separate Redis database, so jobs waiting in a developer's real queue are never consumed
const REDIS_URL = `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || 6379}/15`

describe('Notifications consumer', function () {
  this.timeout(20000)

  let smtp
  let queue
  let consumer

  before(async () => {
    smtp = await startFakeSmtpServer()
    queue = new Queue('notifications', REDIS_URL)
    consumer = spawn('node', [path.join(ROOT, 'consumers', 'notifications-consumer.js')], {
      env: {
        ...process.env,
        NODE_PATH: ROOT,
        QUEUE_REDIS_HOST: REDIS_URL,
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(smtp.port),
        SMTP_USERNAME: 'test-user',
        SMTP_PASSWORD: 'test-password'
      },
      stdio: 'ignore'
    })
  })

  after(async () => {
    consumer.kill()
    await queue.close()
    await smtp.close()
  })

  it('marks a job as failed when the email cannot be sent, and keeps running', async () => {
    const failing = await queue.add({ type: 'confirm-email', to: 'reject@example.com', emailConfirmToken: 'x' })
    const failure = await failing.finished().then(() => null, error => error)
    expect(failure).to.be.instanceOf(Error)

    const working = await queue.add({ type: 'confirm-email', to: 'someone@example.com', emailConfirmToken: 'x' })
    await working.finished()
    expect(smtp.messages).to.have.lengthOf(1)
    expect(consumer.exitCode).to.equal(null)
  })
})
