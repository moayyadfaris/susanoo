const { expect } = require('chai')
const axios = require('axios')
const { startProcess, stopProcess } = require('tests/helpers/processes')

const PORT = process.env.TEST_DASHBOARD_PORT || '4131'
const URL = `http://127.0.0.1:${PORT}/queues`
const USERNAME = 'queue-admin'
const PASSWORD = 'correct:horse-battery'
// Separate Redis database, so a developer's real queue is never touched
const REDIS_URL = `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || 6379}/15`
const SCRIPT = 'queue/dashboard.js'

const start = env => startProcess(SCRIPT, {
  QUEUE_REDIS_HOST: REDIS_URL,
  QUEUE_DASHBOARD_PORT: PORT,
  QUEUE_DASHBOARD_USER: USERNAME,
  QUEUE_DASHBOARD_PASSWORD: PASSWORD,
  ...env
}, 'Bull Board dashboard running')

const request = (path, options = {}) => axios({ url: `${URL}${path}`, validateStatus: () => true, ...options })

describe('Queue dashboard login', function () {
  this.timeout(30000)

  describe('when configured', () => {
    const auth = { username: USERNAME, password: PASSWORD }
    let dashboard

    before(async () => { dashboard = await start() })
    after(() => stopProcess(dashboard))

    it('asks for a login on pages and on the API', async () => {
      for (const path of ['', '/api/queues']) {
        const response = await request(path)
        expect(response.status).to.equal(401)
        expect(response.headers['www-authenticate']).to.match(/^Basic /)
      }
    })

    it('rejects wrong or malformed credentials', async () => {
      const wrong = [
        { auth: { username: USERNAME, password: 'wrong-password' } },
        { auth: { username: 'someone', password: PASSWORD } },
        { headers: { Authorization: 'Basic' } },
        { headers: { Authorization: 'Bearer abc' } }
      ]
      for (const options of wrong) {
        expect((await request('/api/queues', options)).status).to.equal(401)
      }
    })

    it('serves the dashboard with the right credentials', async () => {
      expect((await request('', { auth })).status).to.equal(200)
      const response = await request('/api/queues', { auth })
      expect(response.status).to.equal(200)
      expect(response.data.queues.map(queue => queue.name)).to.deep.equal(['notifications'])
    })

    it('refuses changes requested by another website', async () => {
      const path = '/api/queues/notifications/pause'
      const change = site => request(path, { method: 'put', auth, headers: { 'Sec-Fetch-Site': site } })
      expect((await change('cross-site')).status).to.equal(403)
      expect((await request('/api/queues', { auth })).data.queues[0].isPaused).to.equal(false)
    })

    // Last, because it locks this address out
    it('blocks repeated wrong passwords, but not repeated valid requests', async () => {
      for (let i = 0; i < 30; i++) {
        expect((await request('/api/queues', { auth })).status).to.equal(200)
      }
      let status
      for (let i = 0; i < 25; i++) {
        status = (await request('/api/queues', { auth: { username: USERNAME, password: `guess-${i}` } })).status
      }
      expect(status).to.equal(429)
      expect((await request('/api/queues', { auth })).status).to.equal(429)
    })
  })

  describe('when not configured', () => {
    const startupError = async env => {
      let dashboard
      try {
        dashboard = await start(env)
      } catch (error) {
        return error.message
      }
      await stopProcess(dashboard)
      return null
    }

    it('does not start without a username or password', async () => {
      expect(await startupError({ QUEUE_DASHBOARD_PASSWORD: '' })).to.include('QUEUE_DASHBOARD_PASSWORD')
      expect(await startupError({ QUEUE_DASHBOARD_USER: '' })).to.include('QUEUE_DASHBOARD_USER')
    })

    it('does not start with a short password, and does not print it', async () => {
      const message = await startupError({ QUEUE_DASHBOARD_PASSWORD: 'tooshort' })
      expect(message).to.include('QUEUE_DASHBOARD_PASSWORD')
      expect(message).to.not.include('tooshort')
    })
  })
})
