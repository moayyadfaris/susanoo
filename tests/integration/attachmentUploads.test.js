const { expect } = require('chai')
const axios = require('axios')
const crypto = require('crypto')
const Knex = require('knex')
const sharp = require('sharp')
const { startFakeS3 } = require('tests/helpers/fakeS3')
const { startProcess, stopProcess } = require('tests/helpers/processes')

const TEST_PORT = process.env.TEST_APP_PORT || '4105'
// Separate Redis database, so that sign-up emails never reach a developer's real queue
const REDIS_URL = `redis://${process.env.REDIS_HOST || 'localhost'}:${process.env.REDIS_PORT || 6379}/13`
const API = `http://127.0.0.1:${TEST_PORT}/api/v1`
const PASSWORD = 'Upload@123'
const PNG = Buffer.concat([
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
  Buffer.alloc(1000, 1)
])
// A document is stored as it is, unlike an image
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n')
const HTML = Buffer.alloc(PNG.length, '<script>alert(1)</script>')

const http = axios.create({ validateStatus: () => true })

describe('Attachment uploads', function () {
  this.timeout(60000)

  let fakeS3, server, knex, service, AttachmentDAO
  const users = {}

  before(async () => {
    // Set TEST_S3_ENDPOINT (and the S3_* credentials) to run these tests against a real server
    if (!process.env.TEST_S3_ENDPOINT) fakeS3 = await startFakeS3()
    const endpoint = process.env.TEST_S3_ENDPOINT || fakeS3.endpoint

    knex = Knex({ client: 'pg', connection: { ...require('config').knex.connection } })
    const S3Client = require('clients/S3Client')
    AttachmentDAO = require('database/dao/AttachmentDAO')
    const { AttachmentService } = require('services/attachments')
    const s3 = require('config').s3
    service = new AttachmentService({
      attachmentDAO: AttachmentDAO.bindKnex(knex),
      s3: { client: new S3Client({ ...s3, endpoint }), thumbnailSizes: s3.thumbnailSizes, getMaxSizeForType: type => s3.getMaxSizeForType(type) }
    })

    server = await startProcess('main.js', {
      APP_PORT: TEST_PORT, APP_HOST: '127.0.0.1', QUEUE_REDIS_HOST: REDIS_URL, S3_ENDPOINT: endpoint
    }, 'Server started successfully')
    const passwordHash = await require('helpers').authHelpers.makePasswordHashHelper(PASSWORD)
    for (const [index, name] of ['owner', 'other'].entries()) {
      const email = `upload-${name}-${Date.now()}@example.com`
      const [{ id }] = await knex('users').insert({
        name: `Upload ${name}`, role: 'ROLE_USER', email, passwordHash, isVerified: true, countryId: 108,
        mobileNumber: `96279${String(Date.now()).slice(-6)}${index}`
      }).returning('id')
      users[name] = { id, headers: await login(email, PASSWORD, name) }
    }
    users.admin = { headers: await login(process.env.TEST_EMAIL || 'admin@susano.dev', process.env.TEST_PASSWORD || 'Admin@123', 'admin') }
  })

  after(async () => {
    await stopProcess(server)
    if (knex) {
      await knex('users').whereLike('email', 'upload-%@example.com').del()
      await knex.destroy()
    }
    await fakeS3?.close()
  })

  async function login (email, password, device) {
    const { data } = await http.post(`${API}/web/auth/login`, { email, password, fingerprint: `upload-test-${device}` })
    expect(data.success, JSON.stringify(data)).to.equal(true)
    return { Authorization: `Bearer ${data.data.accessToken}` }
  }

  const start = (file, mimeType, { user = users.owner, ...body } = {}) =>
    http.post(`${API}/attachments/uploads`, { originalName: 'My file.png', mimeType, size: file.length, ...body }, { headers: user.headers })

  const send = ({ url, fields }, file, overrides = {}) => {
    const form = new FormData()
    for (const [name, value] of Object.entries({ ...fields, ...overrides })) form.append(name, value)
    form.append('file', new Blob([file]), 'file')
    return http.post(url, form)
  }

  const complete = (id, user = users.owner) =>
    http.post(`${API}/attachments/uploads/${id}/complete`, {}, { headers: user.headers })

  async function upload (file = PNG, mimeType = 'image/png', options = {}) {
    const { data: { data } } = await start(file, mimeType, options)
    expect((await send(data.upload, file)).status).to.equal(204)
    const response = await complete(data.attachmentId, options.user)
    expect(response.status, JSON.stringify(response.data)).to.equal(200)
    return response.data.data
  }

  const download = url => http.get(url, { responseType: 'arraybuffer' })
  const row = id => knex('attachments').where({ id }).first()
  const createStory = (attachments, user = users.owner) => http.post(`${API}/stories`, {
    title: `Upload story ${crypto.randomBytes(4).toString('hex')}`,
    details: 'A story that is used to test attachments of stories.',
    type: 'STORY',
    attachments
  }, { headers: user.headers })

  describe('uploading', () => {
    it('stores a file that only signed links can read', async () => {
      const attachment = await upload()
      expect(attachment).to.include({ originalName: 'My file.png', mimeType: 'image/png' })

      const file = await download(attachment.url)
      expect(file.status).to.equal(200)
      expect(file.headers['content-type']).to.equal('image/png')
      expect(file.data.length).to.equal(attachment.size)
      expect((await sharp(file.data).metadata())).to.include({ format: 'png', width: 1, height: 1 })
      expect((await download(attachment.downloadUrl)).headers['content-disposition']).to.include('My%20file.png')
      expect((await download(attachment.url.split('?')[0])).status).to.equal(403)
    })

    it('has storage refuse a file with another size, type or name than declared', async () => {
      const { data: { data } } = await start(PNG, 'image/png')
      expect((await send(data.upload, Buffer.concat([PNG, PNG]))).status).to.be.within(400, 403)
      expect((await send(data.upload, PNG, { 'Content-Type': 'text/html' })).status).to.equal(403)
      expect((await send(data.upload, PNG, { key: 'attachments/somewhere-else.png' })).status).to.equal(403)
    })

    it('refuses types and sizes that are not allowed', async () => {
      expect((await start(HTML, 'text/html')).status).to.equal(400)
      expect((await start({ length: 6 * 1024 * 1024 }, 'image/png')).status).to.equal(400)
      expect((await start({ length: 0 }, 'image/png')).status).to.equal(400)
    })

    it('rejects and deletes a file whose content is not the declared type', async () => {
      const { data: { data } } = await start(HTML, 'image/png')
      await send(data.upload, HTML)
      expect((await complete(data.attachmentId)).status).to.equal(422)
      const attachment = await row(data.attachmentId)
      expect(attachment.securityStatus).to.equal('rejected')
      expect(await service.storage.stat(`incoming/${attachment.path}`)).to.equal(null)
      expect(await service.storage.stat(attachment.path)).to.equal(null)
      expect((await createStory([data.attachmentId])).status).to.equal(400)
    })

    it('can be completed only after the upload, once, and by the uploader', async () => {
      const { data: { data } } = await start(PNG, 'image/png')
      expect((await complete(data.attachmentId)).status).to.equal(409)
      await send(data.upload, PNG)
      expect((await complete(data.attachmentId, users.other)).status).to.equal(404)
      const results = await Promise.all([complete(data.attachmentId), complete(data.attachmentId)])
      expect(results.map(result => result.status).sort()).to.deep.equal([200, 409])
      expect((await complete(data.attachmentId)).status).to.equal(409)
    })

    it('needs a login', async () => {
      expect((await start(PNG, 'image/png', { user: { headers: {} } })).status).to.be.within(401, 403)
    })

    it('does not accept a file that is replaced after it was checked', async () => {
      const { attachmentId, upload: form } = await service.startUpload({
        userId: users.owner.id, originalName: 'a.png', mimeType: 'image/png', size: PNG.length
      })
      await send(form, PNG)
      const { storage } = service
      service.storage = Object.create(storage, {
        readStart: { value: async (...args) => {
          const bytes = await storage.readStart(...args)
          await send(form, HTML)
          return bytes
        } }
      })
      const error = await service.completeUpload({ userId: users.owner.id, attachmentId }).then(() => null, e => e)
      service.storage = storage
      expect(error?.status).to.equal(409)
      expect(await storage.stat((await row(attachmentId)).path)).to.equal(null)
      // The replacement is checked as well
      expect((await complete(attachmentId)).status).to.equal(422)
    })

    it('removes abandoned uploads after a day, and nothing else', async () => {
      const finished = await upload()
      const [old, recent] = await Promise.all([start(PNG, 'image/png'), start(PNG, 'image/png')])
      const [oldId, recentId] = [old, recent].map(response => response.data.data.attachmentId)
      await send(old.data.data.upload, PNG)
      const { path } = await row(oldId)
      await knex('attachments').whereIn('id', [oldId, finished.id]).update({ updatedAt: new Date(Date.now() - 25 * 3600 * 1000) })

      expect(await service.removeAbandonedUploads()).to.equal(1)
      expect(await row(oldId)).to.equal(undefined)
      expect(await service.storage.stat(`incoming/${path}`)).to.equal(null)
      expect(await row(recentId)).to.be.an('object')
      expect((await download(finished.url)).status).to.equal(200)
    })
  })

  describe('in stories', () => {
    it('gives readers of the story a working link', async () => {
      const attachment = await upload()
      const created = await createStory([attachment.id])
      expect(created.status, JSON.stringify(created.data)).to.equal(200)
      const { data } = await http.get(`${API}/stories/${created.data.data.id}?include=attachments`, { headers: users.owner.headers })
      expect(data.data.attachments.map(({ id }) => id)).to.deep.equal([attachment.id])
      expect((await download(data.data.attachments[0].url)).status).to.equal(200)
      expect((await download(data.data.attachments[0].thumbnails[0].path)).headers['content-type']).to.equal('image/webp')
    })

    it('links a completed upload to an existing story', async () => {
      const story = (await createStory()).data.data
      const attachment = await upload(PDF, 'application/pdf')
      expect((await download(attachment.url)).data.equals(PDF)).to.equal(true)
      const response = await http.post(`${API}/stories/${story.id}/attachments/${attachment.id}`, {}, { headers: users.owner.headers })
      expect(response.status, JSON.stringify(response.data)).to.equal(200)
    })

    it('does not accept attachments of someone else, or that are not completed', async () => {
      const foreign = await upload(PNG, 'image/png', { user: users.other })
      const unfinished = (await start(PNG, 'image/png')).data.data.attachmentId
      const story = (await createStory()).data.data
      for (const id of [foreign.id, unfinished]) {
        expect((await createStory([id])).status).to.equal(400)
        const link = await http.post(`${API}/stories/${story.id}/attachments/${id}`, {}, { headers: users.owner.headers })
        expect(link.status).to.equal(400)
      }
    })

    it('lets an editor save a story with the attachments it already has', async () => {
      const attachment = await upload()
      const story = (await createStory([attachment.id])).data.data
      const response = await http.patch(`${API}/web/stories/${story.id}`, { attachments: [attachment.id], priority: 'HIGH' }, { headers: users.admin.headers })
      expect(response.status, JSON.stringify(response.data)).to.equal(200)
      expect(await knex('story_attachments').where({ storyId: story.id })).to.have.lengthOf(1)
    })
  })

  describe('as profile image', () => {
    const setImage = (attachmentId, user = users.owner) =>
      http.post(`${API}/users/current/profile-image`, { attachmentId }, { headers: user.headers })

    it('is shown in the profile, and replaces and deletes the previous image', async () => {
      const first = await upload(PNG, 'image/png', { category: 'profile_image' })
      const second = await upload(PNG, 'image/png', { category: 'profile_image' })
      const { path } = await row(first.id)
      expect((await setImage(first.id)).status).to.equal(200)
      const response = await setImage(second.id)
      expect(response.status, JSON.stringify(response.data)).to.equal(200)
      expect((await download(response.data.data.thumbnails[0].path)).status).to.equal(200)
      expect(await row(first.id)).to.equal(undefined)
      expect(await service.storage.stat(path)).to.equal(null)

      const profile = await http.get(`${API}/users/current/profile`, { headers: users.owner.headers })
      expect(profile.status, JSON.stringify(profile.data)).to.equal(200)
      expect((await download(profile.data.data.profileImage)).status).to.equal(200)
    })

    it('has to be a completed image of the same user', async () => {
      const pdf = await upload(PDF, 'application/pdf')
      const foreign = await upload(PNG, 'image/png', { user: users.other })
      expect((await setImage(pdf.id)).status).to.equal(400)
      expect((await setImage(foreign.id)).status).to.equal(400)
    })

    it('cannot be claimed while signing up', async () => {
      const foreign = await upload()
      const email = `upload-signup-${Date.now()}@example.com`
      const signUp = body => http.post(`${API}/users`, {
        name: 'Curious User', email, password: PASSWORD, countryId: 108, mobileNumber: '962795550199', ...body
      })
      expect((await signUp({ profileImageId: foreign.id })).status).to.equal(400)
      const { status, data } = await signUp()
      expect(status, JSON.stringify(data)).to.be.within(200, 201)
    })
  })
})
