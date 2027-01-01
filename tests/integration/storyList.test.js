const { expect } = require('chai')
const axios = require('axios')
const Knex = require('knex')
const config = require('config')
const { startProcess, stopProcess } = require('tests/helpers/processes')

const TEST_PORT = process.env.TEST_APP_PORT || '4110'
const API = `http://127.0.0.1:${TEST_PORT}/api/v1`
const PASSWORD = 'StoryList@Test123'
const http = axios.create({ validateStatus: () => true })

describe('Listing and creating stories', function () {
  this.timeout(60000)

  const suffix = Date.now()
  let server, knex, passwordHash
  let users = 0

  before(async () => {
    knex = Knex({ client: 'pg', connection: { ...config.knex.connection } })
    passwordHash = await require('helpers').authHelpers.makePasswordHashHelper(PASSWORD)
    server = await startProcess('main.js', { APP_PORT: TEST_PORT, APP_HOST: '127.0.0.1', RATE_LIMIT_MAX_TRIES: '1000' }, 'Server started successfully')
  })

  after(async () => {
    await stopProcess(server)
    if (knex) {
      const ids = knex('users').select('id').where('email', 'like', `story-list-${suffix}-%`)
      await knex('stories').whereIn('userId', ids).del()
      await knex('tags').whereIn('createdBy', ids).del()
      await knex('users').where('email', 'like', `story-list-${suffix}-%`).del()
      await knex.destroy()
    }
  })

  async function createUser (role = 'ROLE_USER') {
    const email = `story-list-${suffix}-${++users}@example.com`
    const [{ id }] = await knex('users').insert({
      name: 'Story list', role, email, mobileNumber: `96${suffix}${users}`, passwordHash, isVerified: true
    }).returning('id')
    const { data } = await http.post(`${API}/web/auth/login`, { email, password: PASSWORD, fingerprint: 'story-list-test' })
    expect(data.success, JSON.stringify(data)).to.equal(true)
    return { id, headers: { Authorization: `Bearer ${data.data.accessToken}` } }
  }
  const ok = response => {
    expect(response.status, JSON.stringify(response.data)).to.equal(200)
    return response.data.data
  }
  const post = (user, body, routes = '') => http.post(`${API}${routes}/stories`, {
    details: 'Enough words to describe what this story is about.', ...body
  }, { headers: user.headers })
  const create = async (...args) => ok(await post(...args)).id
  // Only superadmins may create reports
  async function createReport (user, body, routes) {
    const id = await create(user, { ...body, type: 'STORY' }, routes)
    await knex('stories').where({ id }).update({ type: 'REPORT' })
    return id
  }
  const get = (user, params, routes = '') => http.get(`${API}${routes}/stories`, { headers: user.headers, params })
  const list = async (...args) => ok(await get(...args)).map(({ id }) => id).sort((a, b) => a - b)

  it('shows every user only their own stories', async () => {
    const [first, second] = [await createUser(), await createUser()]
    const mine = await create(first, { title: 'Of the first user', type: 'STORY' })
    const theirs = await create(second, { title: 'Of the second user', type: 'STORY' })
    expect(await list(first)).to.deep.equal([mine])
    expect(await list(second)).to.deep.equal([theirs])
    expect(await list(first)).to.deep.equal([mine])
  })

  it('does not mix up different filters and pages', async () => {
    const user = await createUser()
    const story = await create(user, { title: 'A story', type: 'STORY' })
    const report = await createReport(user, { title: 'A report' })
    expect(await list(user)).to.deep.equal([story, report])
    expect(await list(user, { type: 'REPORT' })).to.deep.equal([report])
    expect(await list(user, { type: 'STORY' })).to.deep.equal([story])
    expect(await list(user, { limit: 1, page: 1 })).to.deep.equal([report])
    expect(await list(user, { limit: 1, page: 2 })).to.deep.equal([story])
  })

  it('always shows the current stories', async () => {
    const user = await createUser()
    const first = await create(user, { title: 'The first story', type: 'STORY' })
    expect(await list(user)).to.deep.equal([first])
    const second = await create(user, { title: 'The second story', type: 'STORY' })
    expect(await list(user)).to.deep.equal([first, second])
    expect(await list(user, { noCache: true })).to.deep.equal([first, second])
  })

  it('filters by tags', async () => {
    const user = await createUser()
    const both = await create(user, { title: 'Both tags', type: 'STORY', tags: ['sport', 'أخبار'] })
    const sport = await createReport(user, { title: 'One tag', tags: ['Sport'] })
    await create(user, { title: 'No tags', type: 'STORY' })
    expect(await list(user, { tags: 'sport' })).to.deep.equal([both, sport])
    expect(await list(user, { tags: 'SPORT,أخبار' })).to.deep.equal([both, sport])
    expect(await list(user, { tags: 'أخبار' })).to.deep.equal([both])
    expect(await list(user, { tags: 'sport', type: 'REPORT' })).to.deep.equal([sport])
    expect(await list(user, { tags: 'unknown' })).to.deep.equal([])
    expect((await get(user, { tags: 'sport', limit: 1 })).data.pagination.total).to.equal(2)
    expect((await get(user, { tags: 'two words' })).status).to.equal(400)
  })

  it('accepts a type when creating and listing on the web routes', async () => {
    const [editor, superadmin] = [await createUser('ROLE_EDITOR'), await createUser('ROLE_SUPERADMIN')]
    const typeOf = async id => (await knex('stories').where({ id }).first()).type
    expect(await typeOf(await create(editor, { title: 'Web story', type: 'STORY' }, '/web'))).to.equal('STORY')
    expect(await typeOf(await create(editor, { title: 'Web story without type' }, '/web'))).to.equal('STORY')
    expect((await post(editor, { title: 'Web report', type: 'REPORT' }, '/web')).status).to.equal(403)
    expect((await post(editor, { title: 'Web other', type: 'OTHER' }, '/web')).status).to.equal(400)

    const report = await create(superadmin, { title: 'Web report', type: 'REPORT' }, '/web')
    expect(await typeOf(report)).to.equal('REPORT')
    const ofEditor = await createReport(editor, { title: 'Report of the editor' }, '/web')
    expect(await list(editor, { type: 'REPORT' }, '/web')).to.deep.equal([ofEditor])
    expect(await list(editor, { type: 'STORY' }, '/web')).to.have.lengthOf(2)
    expect((await get(editor, { type: 'OTHER' }, '/web')).status).to.equal(400)
  })

  it('limits how many stories a user can create', async () => {
    const user = await createUser()
    for (let n = 1; n <= 10; n++) await create(user, { title: `Story number ${n}`, type: 'STORY' })
    expect((await post(user, { title: 'One too many', type: 'STORY' })).status).to.equal(429)
    expect(await list(user)).to.have.lengthOf(10)
  })
})
