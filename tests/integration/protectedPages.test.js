const { expect } = require('chai')
const http = require('http')
const { startProcess, stopProcess } = require('tests/helpers/processes')

const PORT = process.env.TEST_APP_PORT || '4110'
const USERNAME = 'page-admin'
const PASSWORD = 'correct-horse-battery'

// Not axios: it would change unusual addresses before sending them
const get = (path, password, username = USERNAME) => new Promise((resolve, reject) => {
  const auth = password && `${username}:${password}`
  http.get({ host: '127.0.0.1', port: PORT, path, auth }, response => {
    let body = ''
    response.on('data', chunk => { body += chunk })
    response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }))
  }).on('error', reject)
})

describe('Pages protected by a password', function () {
  this.timeout(60000)
  let server

  const start = NODE_ENV => async () => {
    server = await startProcess('main.js', {
      NODE_ENV, APP_PORT: PORT, APP_HOST: '127.0.0.1', RATE_LIMIT_MAX_TRIES: '1000', BASIC_AUTH_USER: USERNAME, BASIC_AUTH_PASSWORD: PASSWORD
    }, 'Server started successfully')
  }
  const stop = () => stopProcess(server)

  async function expectLogin (paths) {
    for (const path of paths) {
      const response = await get(path)
      expect(response.status, path).to.equal(401)
      expect(response.headers['www-authenticate'], path).to.match(/^Basic /)
    }
  }

  describe('in development', () => {
    before(start('development'))
    after(stop)

    it('asks for a login', () => expectLogin([
      '/metrics', '/metrics/', '/metrics?a=1', '/metrics/prom',
      '/swagger-stats', '/swagger-stats/', '/swagger-stats/stats', '/swagger-stats/metrics',
      '/api-docs/'
    ]))

    it('asks for a login when the address is written differently', () => expectLogin([
      '/METRICS', '/Api-Docs/', `http://127.0.0.1:${PORT}/metrics`
    ]))

    it('shows the pages after login', async () => {
      expect(JSON.parse((await get('/metrics', PASSWORD)).body)).to.have.property('system')
      expect(JSON.parse((await get('/swagger-stats/stats', PASSWORD)).body)).to.have.property('all')
      for (const path of ['/swagger-stats/', '/api-docs/']) {
        const { status, headers } = await get(path, PASSWORD)
        expect(status, path).to.equal(200)
        expect(headers['content-type'], path).to.match(/^text\/html/)
      }
    })

    it('lets a monitoring tool read the metrics regularly', async () => {
      for (let n = 0; n < 130; n++) expect((await get('/metrics', PASSWORD)).status, `request ${n}`).to.equal(200)
    })

    it('leaves the API and the health check open', async () => {
      for (const path of ['/health-check', '/api/v1/countries']) expect((await get(path)).status, path).to.equal(200)
    })

    // Last, because it locks this address out
    it('stops guessing of the password', async () => {
      const statuses = []
      for (let n = 0; n < 6; n++) statuses.push((await get('/metrics', `wrong-${n}`)).status)
      expect(statuses).to.deep.equal([401, 401, 401, 401, 401, 429])
      expect((await get('/metrics', PASSWORD)).status).to.equal(429)
    })
  })

  describe('in production', () => {
    before(start('production'))
    after(stop)

    it('asks for a login', () => expectLogin(['/metrics', '/METRICS', '/swagger-stats/']))

    it('stops guessing with many usernames', async () => {
      for (let n = 0; n < 100; n++) expect((await get('/metrics', 'wrong', `user-${n}`)).status).to.equal(401)
      expect((await get('/metrics', 'wrong', 'another')).status).to.equal(429)
    })
  })
})
