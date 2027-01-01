const { expect } = require('chai')
const axios = require('axios')
const Knex = require('knex')
const config = require('config')
const { startProcess, stopProcess } = require('tests/helpers/processes')

const TEST_PORT = process.env.TEST_APP_PORT || '4109'
const API = `http://127.0.0.1:${TEST_PORT}/api/v1`
const PASSWORD = 'Language@Test123'
const http = axios.create({ validateStatus: () => true })

describe('Text in any language', function () {
  this.timeout(60000)

  const suffix = Date.now()
  let server, knex, user, headers, accessToken
  let output = ''

  before(async () => {
    knex = Knex({ client: 'pg', connection: { ...config.knex.connection } })
    server = await startProcess('main.js', { APP_PORT: TEST_PORT, APP_HOST: '127.0.0.1', RATE_LIMIT_MAX_TRIES: '1000' }, 'Server started successfully')
    server.stdout.on('data', chunk => { output += chunk })
    server.stderr.on('data', chunk => { output += chunk })
    ;[user] = await knex('users').insert({
      name: 'Language test',
      role: 'ROLE_SUPERADMIN',
      email: `language-${suffix}@example.com`,
      mobileNumber: `9629${suffix}`,
      passwordHash: await require('helpers').authHelpers.makePasswordHashHelper(PASSWORD),
      isVerified: true
    }).returning('*')
    const { data } = await http.post(`${API}/auth/login`, { email: user.email, password: PASSWORD, fingerprint: 'language-test' })
    expect(data.success, JSON.stringify(data)).to.equal(true)
    accessToken = data.data.accessToken
    headers = { Authorization: `Bearer ${accessToken}` }
  })

  after(async () => {
    await stopProcess(server)
    if (knex) {
      if (user) {
        await knex('stories').where({ userId: user.id }).del()
        await knex('tags').where({ createdBy: user.id }).del()
      }
      await knex('users').where('email', 'like', `language-${suffix}%`).del()
      await knex.destroy()
    }
  })

  const create = (body, routes = '') => http.post(`${API}${routes}/stories`, {
    details: 'Enough words to describe what this story is about.', ...(!routes && { type: 'STORY' }), ...body
  }, { headers })
  const ok = response => {
    expect(response.status, JSON.stringify(response.data)).to.equal(200)
    return response.data.data
  }
  const saved = id => knex('stories').where({ id }).first()

  const titles = [
    'Breaking News: Major Development',
    'It\'s "official" – R&D spends 50% more / year',
    'عاجل: افتتاح المعرض الدولي، اليوم!',
    'Café opens in Zürich',
    '東京で地震',
    'Goal! ⚽ 3–1'
  ]
  for (const routes of ['', '/web']) {
    it(`saves titles unchanged (${routes || '/app'})`, async () => {
      for (const title of titles) {
        const { id } = ok(await create({ title: `${title} ${routes}` }, routes))
        expect((await saved(id)).title).to.equal(`${title} ${routes}`.trim())
      }
    })
  }

  it('updates titles, and saves them up to the documented length', async () => {
    const { id, version } = ok(await create({ title: 'To be changed' }))
    const title = 'خبر: '.padEnd(500, 'ا')
    ok(await http.patch(`${API}/stories/${id}`, { title, expectedVersion: version }, { headers }))
    expect((await saved(id)).title).to.equal(title)
    expect((await create({ title: `${title}ا` })).status).to.equal(400)
  })

  it('still refuses markup, attacks, control characters and empty titles', async () => {
    for (const title of ['<script>alert(1)</script>', '\' OR \'1\'=\'1', 'Bell \u0007 rings', '     ']) {
      expect((await create({ title })).status, title).to.equal(400)
    }
  })

  it('saves tags', async () => {
    const tags = ['أخبار', 'économie']
    const { id, version } = ok(await create({ title: 'With tags', tags }))
    const tagsOf = async () => (await knex('tags').join('story_tags', 'tags.id', 'tagId').where({ storyId: id }).pluck('name')).sort()
    expect(await tagsOf()).to.deep.equal([...tags].sort())

    ok(await http.patch(`${API}/stories/${id}`, { tags: ['رياضة'], expectedVersion: version }, { headers }))
    expect(await tagsOf()).to.deep.equal(['رياضة'])

    expect((await create({ title: 'Bad tag', tags: ['two words'] })).status).to.equal(400)
  })

  it('finds stories', async () => {
    const { id } = ok(await create({ title: `O'Brien يفوز: ${suffix}`, tags: ['انتخابات', 'انتخابات-2027'] }))
    ok(await create({ title: 'Something else' }))
    for (const routes of ['', '/web']) {
      for (const term of ['o\'brien', 'يفوز:', 'انتخابات']) {
        const found = ok(await http.get(`${API}${routes}/stories`, { headers, params: { term } }))
        expect(found.map(story => story.id), `${routes} ${term}`).to.deep.equal([id])
      }
      const byOwner = ok(await http.get(`${API}${routes}/stories`, { headers, params: { term: 'language TEST' } }))
      expect(byOwner.length).to.be.greaterThan(1)
    }
  })

  it('accepts names at registration', () => {
    const { UserService } = require('services/users')
    const validateName = UserService.prototype.validateName
    for (const name of ['محمد الفارس', 'José O’Neil', 'Jean-Luc', 'Dr. Zoë', '李小龍']) expect(validateName(name), name).to.equal(true)
    for (const name of ['x', '---', 'R2D2', '<b>Bob</b>', 'a@b.co']) expect(validateName(name), name).to.equal(false)
  })

  it('does not print tokens or their contents', async () => {
    output = ''
    const since = Date.now()
    ok(await http.get(`${API}/stories`, { headers }))
    while (!output.includes('/stories') && Date.now() - since < 2000) await new Promise(resolve => setTimeout(resolve, 20))
    const payload = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url'))
    expect(output).to.include('/stories')
    expect(output).to.not.include(accessToken)
    expect(output).to.not.include(payload.email)
    expect(output).to.not.include(String(payload.exp))
  })
})
