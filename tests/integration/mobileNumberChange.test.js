const { expect } = require('chai')
const axios = require('axios')
const Knex = require('knex')
const Redis = require('ioredis')
const { Queue } = require('bullmq')
const config = require('config')
const predictableCodes = require('tests/helpers/predictableCodes')
const { startFakeTwilio } = require('tests/helpers/fakeTwilio')
const { startProcess, stopProcess } = require('tests/helpers/processes')

const TEST_PORT = process.env.TEST_APP_PORT || '4108'
const API = `http://127.0.0.1:${TEST_PORT}/api/v1`
const REDIS = `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || 6379}`
const PASSWORD = 'Mobile@Test123'
const JORDAN = 108
const http = axios.create({ validateStatus: () => true })

describe('Mobile number change', function () {
  this.timeout(60000)

  const suffix = Date.now()
  let twilio, server, consumer, knex, redis
  let numbers = 0

  before(async () => {
    twilio = await startFakeTwilio()
    knex = Knex({ client: 'pg', connection: { ...config.knex.connection } })
    redis = new Redis(REDIS)
    // Separate Redis database, so jobs waiting in a developer's real queue are never consumed
    const env = { QUEUE_REDIS_HOST: `${REDIS}/15` }
    ;[server, consumer] = await Promise.all([
      startProcess('main.js', { ...env, APP_PORT: TEST_PORT, APP_HOST: '127.0.0.1', RATE_LIMIT_MAX_TRIES: '1000' }, 'Server started successfully'),
      startProcess('consumers/notifications-consumer.js', { ...env, ...twilio.env })
    ])
  })

  after(async () => {
    await Promise.all([stopProcess(server), stopProcess(consumer)])
    if (knex) {
      await knex('users').where('email', 'like', `mobile-${suffix}-%`).del()
      await knex.destroy()
    }
    redis?.disconnect()
    await twilio?.close()
  })

  const nextNumber = () => `96277${String(suffix).slice(-5)}${String(numbers++).padStart(2, '0')}`

  async function createUser () {
    const mobileNumber = nextNumber()
    const [user] = await knex('users').insert({
      name: 'Mobile test',
      role: 'ROLE_USER',
      email: `mobile-${suffix}-${numbers}@example.com`,
      mobileNumber,
      passwordHash: await require('helpers').authHelpers.makePasswordHashHelper(PASSWORD),
      isVerified: true,
      countryId: JORDAN
    }).returning('*')
    const { data } = await http.post(`${API}/web/auth/login`, { email: user.email, password: PASSWORD, fingerprint: 'mobile-change-test' })
    expect(data.success, JSON.stringify(data)).to.equal(true)
    return { ...user, headers: { Authorization: `Bearer ${data.data.accessToken}` } }
  }

  const post = (user, route, body) => http.post(`${API}/users/current/${route}`, body, { headers: user.headers })
  const change = (user, newMobileNumber, newMobileCountryId = JORDAN) =>
    post(user, 'change-mobile-number', { newMobileNumber, newMobileCountryId })
  const resend = user => post(user, 'resend-otp', { type: 'MOBILE_NUMBER' })
  const confirm = (user, code) => post(user, 'confirm-otp', { type: 'MOBILE_NUMBER', code })
  const numberOf = async user => (await knex('users').where({ id: user.id }).first()).mobileNumber
  const ok = response => expect(response.status, JSON.stringify(response.data)).to.equal(200)

  // The nth message to this number, and the code in it
  async function codeSentTo (number, count = 1) {
    for (let i = 0; i < 100; i++) {
      const sent = twilio.messages.filter(message => message.to === `+${number}`)
      if (sent.length >= count) return sent[count - 1].text.match(/\d{4,}/)[0]
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw new Error(`No message ${count} to ${number}`)
  }
  const wrong = code => code[0] === '1' ? `2${code.slice(1)}` : `1${code.slice(1)}`

  it('switches to the new number once the code sent to it is entered', async () => {
    const user = await createUser()
    const number = nextNumber()
    ok(await change(user, number))
    const code = await codeSentTo(number)
    expect(await numberOf(user)).to.equal(user.mobileNumber)

    expect((await confirm(user, wrong(code))).status).to.equal(401)
    expect(await numberOf(user)).to.equal(user.mobileNumber)
    ok(await confirm(user, code))
    expect(await knex('users').where({ id: user.id }).first()).to.include({ mobileNumber: number, newMobileNumber: null })
    expect((await confirm(user, code)).status).to.equal(401)
  })

  it('does not accept codes calculated from the email address', async () => {
    const user = await createUser()
    const number = nextNumber()
    ok(await change(user, number))
    const code = await codeSentTo(number)
    for (const guess of predictableCodes(user.email, code.length)) {
      if (guess !== code) expect((await confirm(user, guess)).status).to.equal(401)
    }
    expect(await numberOf(user)).to.equal(user.mobileNumber)
  })

  it('stops accepting a code after five wrong attempts', async () => {
    const user = await createUser()
    const number = nextNumber()
    ok(await change(user, number))
    const code = await codeSentTo(number)
    for (let i = 0; i < 5; i++) expect((await confirm(user, wrong(code))).status).to.equal(401)
    expect((await confirm(user, code)).status).to.equal(401)

    ok(await resend(user))
    ok(await confirm(user, await codeSentTo(number, 2)))
  })

  it('accepts only the latest code, for the number it was sent to', async () => {
    const user = await createUser()
    const [first, second] = [nextNumber(), nextNumber()]
    ok(await change(user, first))
    const oldCode = await codeSentTo(first)
    ok(await change(user, second))
    const code = await codeSentTo(second)
    if (oldCode !== code) expect((await confirm(user, oldCode)).status).to.equal(401)
    ok(await confirm(user, code))
    expect(await numberOf(user)).to.equal(second)
  })

  it('stores codes with an expiry time', async () => {
    const user = await createUser()
    const number = nextNumber()
    ok(await change(user, number))
    const code = await codeSentTo(number)
    const [key] = await redis.keys(`*mobile-change*${user.id}`)
    expect(await redis.ttl(key)).to.be.within(1, 300)
    await redis.del(key)
    expect((await confirm(user, code)).status).to.equal(401)
  })

  it('limits the messages one user can send', async () => {
    const user = await createUser()
    const number = nextNumber()
    ok(await change(user, number))
    for (let i = 0; i < 4; i++) ok(await resend(user))
    expect((await resend(user)).status).to.equal(429)
    expect((await change(user, nextNumber())).status).to.equal(429)
    ok(await confirm(user, await codeSentTo(number, 5)))
  })

  it('refuses taken numbers, also when taken while waiting for the code', async () => {
    const [user, other] = [await createUser(), await createUser()]
    expect((await change(user, other.mobileNumber)).status).to.equal(409)

    const number = nextNumber()
    ok(await change(user, number))
    const code = await codeSentTo(number)
    await knex('users').where({ id: other.id }).update({ mobileNumber: number })
    expect((await confirm(user, code)).status).to.equal(409)
    expect(await numberOf(user)).to.equal(user.mobileNumber)
  })

  it('needs the country code in the number, and ignores separators', async () => {
    const user = await createUser()
    expect((await change(user, '0791234567')).status).to.equal(400)
    expect((await change(user, nextNumber(), 999999)).status).to.equal(400)
    const number = nextNumber()
    ok(await change(user, `${number.slice(0, 3)} ${number.slice(3, 6)}-${number.slice(6)}`))
    ok(await confirm(user, await codeSentTo(number)))
    expect(await numberOf(user)).to.equal(number)
  })

  it('refuses to confirm or resend without a requested change', async () => {
    const user = await createUser()
    expect((await resend(user)).status).to.equal(400)
    expect((await confirm(user, '1234')).status).to.equal(401)
    expect(await numberOf(user)).to.equal(user.mobileNumber)
  })

  it('does not retry a number that Twilio refuses', async () => {
    const user = await createUser()
    const number = `96277${String(suffix).slice(-3)}0000`
    ok(await change(user, number))

    const queue = new Queue(config.queue.notificationsName, { connection: { url: `${REDIS}/15` }, prefix: config.queue.prefix })
    try {
      let job
      for (let i = 0; i < 60 && !(job?.attemptsMade); i++) {
        await new Promise(resolve => setTimeout(resolve, 50))
        job = (await queue.getJobs(['failed', 'delayed'])).find(({ data }) => data.to === number)
      }
      expect(await job.getState()).to.equal('failed')
      expect(twilio.attempts.filter(to => to === `+${number}`)).to.have.lengthOf(1)
    } finally {
      await queue.close()
    }
  })
})
