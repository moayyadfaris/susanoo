const { expect } = require('chai')
const axios = require('axios')
const Knex = require('knex')
const { startProcess, stopProcess } = require('tests/helpers/processes')

const TEST_PORT = process.env.TEST_APP_PORT || '4106'
const API = `http://127.0.0.1:${TEST_PORT}/api/v1`
const http = axios.create({ validateStatus: () => true })

describe('Permanent story deletion', function () {
  this.timeout(60000)

  const suffix = Date.now()
  let server, knex, headers, attachmentId, categoryId
  const storyIds = []

  before(async () => {
    knex = Knex({ client: 'pg', connection: { ...require('config').knex.connection } })
    server = await startProcess('main.js', { APP_PORT: TEST_PORT, APP_HOST: '127.0.0.1' }, 'Server started successfully')
    const { data } = await http.post(`${API}/auth/login`, {
      email: process.env.TEST_EMAIL || 'admin@susano.dev',
      password: process.env.TEST_PASSWORD || 'Admin@123',
      fingerprint: 'story-delete-test'
    })
    expect(data.success, JSON.stringify(data)).to.equal(true)
    headers = { Authorization: `Bearer ${data.data.accessToken}` }

    const { id: userId } = await knex('users').where({ email: process.env.TEST_EMAIL || 'admin@susano.dev' }).first()
    ;[{ id: attachmentId }] = await knex('attachments').insert({
      userId, path: `attachments/delete-test-${suffix}.png`, mimeType: 'image/png', size: 1, originalName: 'a.png', securityStatus: 'safe'
    }).returning('id')
    ;[{ id: categoryId }] = await knex('categories').insert({ name: `Delete test ${suffix}`, slug: `delete-test-${suffix}` }).returning('id')
  })

  after(async () => {
    await stopProcess(server)
    if (!knex) return
    await knex('stories').whereIn('id', storyIds).del()
    await knex('tags').where('name', 'like', `%${suffix}`).del()
    await knex('attachments').where({ id: attachmentId || 0 }).del()
    await knex('categories').where({ id: categoryId || 0 }).del()
    await knex.destroy()
  })

  async function createStory (title, extra = {}) {
    const { status, data } = await http.post(`${API}/stories`, {
      title: `${title} ${suffix}`,
      details: 'A story that is used to test permanent deletion.',
      type: 'STORY',
      tags: [`shared-a-${suffix}`, `shared-b-${suffix}`],
      attachments: [attachmentId],
      ...extra
    }, { headers })
    expect(status, JSON.stringify(data)).to.equal(200)
    storyIds.push(data.data.id)
    await knex('story_categories').insert({ storyId: data.data.id, categoryId })
    return data.data.id
  }

  const remove = (id, params) => http.delete(`${API}/stories/${id}`, { headers, params })
  const linksOf = async storyId => {
    const [tags, attachments, categories] = await Promise.all([
      knex('story_tags').where({ storyId }).pluck('tagId'),
      knex('story_attachments').where({ storyId }).pluck('attachmentId'),
      knex('story_categories').where({ storyId }).pluck('categoryId')
    ])
    return { tags: tags.sort(), attachments, categories }
  }

  it('leaves tags, attachments and categories to the other stories that use them', async () => {
    const kept = await createStory('Kept story')
    const deleted = await createStory('Deleted story')
    const before = await linksOf(kept)
    expect(before.tags).to.have.lengthOf(2)
    expect(await linksOf(deleted)).to.deep.equal(before)

    const response = await remove(deleted, { permanent: true })
    expect(response.status, JSON.stringify(response.data)).to.equal(200)

    expect(await knex('stories').where({ id: deleted })).to.have.lengthOf(0)
    expect(await linksOf(deleted)).to.deep.equal({ tags: [], attachments: [], categories: [] })
    expect(await linksOf(kept)).to.deep.equal(before)
    expect(await knex('tags').whereIn('id', before.tags)).to.have.lengthOf(2)
    expect(await knex('attachments').where({ id: attachmentId })).to.have.lengthOf(1)
  })

  it('keeps child stories, without a parent', async () => {
    const parent = await createStory('Parent story')
    const child = await createStory('Child story')
    await knex('stories').where({ id: child }).update({ parentId: parent })
    expect((await remove(parent, { permanent: true })).status).to.equal(200)
    expect((await knex('stories').where({ id: child }).first()).parentId).to.equal(null)
  })

  it('works for a story that was removed before', async () => {
    const id = await createStory('Removed story')
    expect((await remove(id)).status).to.equal(200)
    const response = await remove(id, { permanent: true })
    expect(response.status, JSON.stringify(response.data)).to.equal(200)
    expect(await knex('stories').where({ id })).to.have.lengthOf(0)
  })
})
