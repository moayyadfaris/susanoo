const { expect } = require('chai')
const { Queue, QueueEvents } = require('bullmq')
const Redis = require('ioredis')
const config = require('config')
const { startFakeSmtpServer } = require('tests/helpers/fakeSmtpServer')
const { startProcess, stopProcess } = require('tests/helpers/processes')

// Separate Redis database, so jobs waiting in a developer's real queue are never consumed
const REDIS_URL = `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || 6379}/15`
const WAIT = 10000

describe('Notifications consumer', function () {
  this.timeout(20000)

  let smtp, connection, queue, events, consumer

  before(async () => {
    smtp = await startFakeSmtpServer()
    connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null })
    const options = { connection, prefix: config.queue.prefix }
    queue = new Queue(config.queue.notificationsName, {
      ...options,
      defaultJobOptions: { ...config.queue.defaultJobOptions, backoff: { type: 'fixed', delay: 50 } }
    })
    events = new QueueEvents(config.queue.notificationsName, options)
    await events.waitUntilReady()
    consumer = await startProcess('consumers/notifications-consumer.js', {
      QUEUE_REDIS_HOST: REDIS_URL,
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtp.port),
      SMTP_USERNAME: 'test-user',
      SMTP_PASSWORD: 'test-password'
    })
  })

  after(async () => {
    await stopProcess(consumer)
    await events.close()
    await queue.close()
    connection.disconnect()
    await smtp.close()
  })

  const add = data => queue.add(data.type, data)
  const attemptsOf = async job => (await queue.getJob(job.id)).attemptsMade

  it('retries after a temporary mail server error', async () => {
    const job = await add({ type: 'confirm-email', to: 'flaky@example.com', emailConfirmToken: 'x' })
    await job.waitUntilFinished(events, WAIT)
    expect(await attemptsOf(job)).to.equal(2)
    expect(smtp.messages).to.have.lengthOf(1)
  })

  it('fails without retrying when the recipient is permanently refused', async () => {
    const job = await add({ type: 'confirm-email', to: 'reject@example.com', emailConfirmToken: 'x' })
    const failure = await job.waitUntilFinished(events, WAIT).then(() => null, error => error)
    expect(failure).to.be.instanceOf(Error)
    expect(await attemptsOf(job)).to.equal(1)
  })

  it('fails jobs of an unknown type', async () => {
    const job = await add({ type: 'no-such-type' })
    const failure = await job.waitUntilFinished(events, WAIT).then(() => null, error => error)
    expect(failure?.message).to.include('Unknown notification type')
  })

  it('stops cleanly on SIGTERM', async () => {
    await stopProcess(consumer)
    expect(consumer.exitCode).to.equal(0)
  })
})
