const { expect } = require('chai')
const axios = require('axios')
const Knex = require('knex')
const config = require('config')
const sessionConfig = require('config/session')
const { RedisClient } = require('clients')
const logger = require('util/logger')
const { startProcess, stopProcess } = require('tests/helpers/processes')

const TEST_PORT = process.env.TEST_APP_PORT || '4110'
const API = `http://127.0.0.1:${TEST_PORT}/api/v1`
const PASSWORD = 'RedisExpiry@Test123'
const DAY = 24 * 60 * 60
const http = axios.create({ validateStatus: () => true })

describe('Expiry of data in Redis', function () {
  this.timeout(60000)

  const suffix = Date.now()
  const emails = `redis-expiry-${suffix}-%`
  let server, knex, redis, raw, passwordHash
  let users = 0

  before(async () => {
    knex = Knex({ client: 'pg', connection: { ...config.knex.connection } })
    raw = require('redis').createClient({ socket: { host: config.redis.host, port: config.redis.port } })
    await raw.connect()
    redis = new RedisClient({ host: config.redis.host, port: config.redis.port, logger })
    passwordHash = await require('helpers').authHelpers.makePasswordHashHelper(PASSWORD)
    server = await startProcess('main.js', { APP_PORT: TEST_PORT, APP_HOST: '127.0.0.1', RATE_LIMIT_MAX_TRIES: '1000' }, 'Server started successfully')
  })

  after(async () => {
    await stopProcess(server)
    if (knex) {
      const ids = await knex('users').where('email', 'like', emails).pluck('id')
      for (const id of ids) {
        const keys = await raw.keys(`*${id}*`)
        if (keys.length) await raw.del(keys)
      }
      await knex('stories').whereIn('userId', ids).del()
      await knex('users').whereIn('id', ids).del()
      await knex.destroy()
    }
    if (redis) await redis.disconnect()
    if (raw?.isOpen) await raw.disconnect()
  })

  async function createUser () {
    const email = `redis-expiry-${suffix}-${++users}@example.com`
    const [{ id }] = await knex('users').insert({
      name: 'Redis expiry', role: 'ROLE_USER', email, mobileNumber: `96${suffix}${users}`, passwordHash, isVerified: true
    }).returning('id')
    return { id, email }
  }

  async function login ({ email }, body = {}) {
    const { data } = await http.post(`${API}/web/auth/login`, { email, password: PASSWORD, fingerprint: 'redis-expiry-test', ...body })
    expect(data.success, JSON.stringify(data)).to.equal(true)
    return { Authorization: `Bearer ${data.data.accessToken}` }
  }

  const createStory = (headers, title) => http.post(`${API}/stories`, {
    title, type: 'STORY', details: 'Enough words to describe what this story is about.'
  }, { headers })

  it('keeps the sessions of a user until the last one ends', async () => {
    const user = await createUser()
    const key = sessionConfig.redis.userSessionsKey(user.id)

    await login(user)
    expect(await raw.ttl(key)).to.be.within(DAY - 60, DAY)

    const remembered = await login(user, { rememberMe: true })
    expect(await raw.ttl(key)).to.be.within(30 * DAY - 60, 30 * DAY)

    // A shorter session afterwards must not end the remembered one early
    await login(user)
    expect(await raw.ttl(key)).to.be.within(30 * DAY - 60, 30 * DAY)
    expect((await http.get(`${API}/stories`, { headers: remembered })).status).to.equal(200)
  })

  it('counts created stories per hour', async () => {
    const user = await createUser()
    const headers = await login(user)
    // Earlier versions kept this counter forever, which blocked users for good
    await raw.set(`story_create_rate:${user.id}`, '10')

    const statuses = await Promise.all(Array.from({ length: 12 }, async (_, n) => (await createStory(headers, `Story number ${n}`)).status))
    expect(statuses.filter(status => status === 200)).to.have.lengthOf(10)
    expect(statuses.filter(status => status === 429)).to.have.lengthOf(2)

    const counters = await raw.keys(`story_create_rate:${user.id}:*`)
    expect(counters).to.have.lengthOf(1)
    expect(await raw.ttl(counters[0])).to.be.within(3500, 3600)
  })

  it('does not accept an expiry it would ignore', async () => {
    const key = `redis-expiry-test:${suffix}`
    try {
      await redis.setKey(key, 'value', { ttl: 60 })
      expect(await raw.ttl(key)).to.be.within(55, 60)
      for (const options of [60, { ttl: 0 }, { ttl: 1.5 }, { ttl: NaN }]) {
        let error
        await redis.setKey(key, 'other', options).catch(e => { error = e })
        expect(error, JSON.stringify(options)).to.be.an('error')
      }
      expect(await redis.getKey(key)).to.equal('value')
    } finally {
      await raw.del(key)
    }
  })

  it('does not store lists of interests', async () => {
    const headers = await login(await createUser())
    const search = `redis-expiry-${suffix}`
    expect((await http.get(`${API}/interests`, { headers, params: { search } })).status).to.equal(200)
    expect(await raw.keys(`*${search}*`)).to.deep.equal([])
  })
})
