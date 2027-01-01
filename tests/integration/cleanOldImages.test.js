const { execFile } = require('child_process')
const crypto = require('crypto')
const { expect } = require('chai')
const Knex = require('knex')
const sharp = require('sharp')
const config = require('config')
const { startFakeS3 } = require('tests/helpers/fakeS3')

describe('Cleaning old images', function () {
  this.timeout(60000)

  let fakeS3, endpoint, knex, service, cleanOldImages, userId, photo

  before(async () => {
    // Set TEST_S3_ENDPOINT (and the S3_* credentials) to run these tests against a real server
    if (!process.env.TEST_S3_ENDPOINT) fakeS3 = await startFakeS3()
    endpoint = process.env.TEST_S3_ENDPOINT || fakeS3.endpoint
    knex = Knex({ client: 'pg', connection: { ...config.knex.connection } })
    const S3Client = require('clients/S3Client')
    const { AttachmentService } = require('services/attachments')
    cleanOldImages = require('services/attachments/cleanOldImages')
    service = new AttachmentService({
      attachmentDAO: require('database/dao/AttachmentDAO').bindKnex(knex),
      s3: { client: new S3Client({ ...config.s3, endpoint }), thumbnailSizes: ['100_100', '300_200'] }
    })
    ;[{ id: userId }] = await knex('users').insert({
      name: 'Old images', role: 'ROLE_USER', email: `old-images-${Date.now()}@example.com`, passwordHash: 'x', mobileNumber: `9628${Date.now()}`
    }).returning('id')
    photo = await sharp({ create: { width: 800, height: 400, channels: 3, background: 'red' } })
      .withExif({ IFD0: { Make: 'SecretCamera' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '31/1 57/1 0/1' } })
      .jpeg().toBuffer()
  })

  afterEach(() => knex('attachments').where({ userId }).del())

  after(async () => {
    if (knex) {
      await knex('users').where({ id: userId }).del()
      await knex.destroy()
    }
    await fakeS3?.close()
  })

  // As earlier versions stored them
  async function oldImage (file = photo, { mimeType = 'image/jpeg', extension = 'jpg', ...columns } = {}) {
    const path = `attachments/2020/3/${crypto.randomUUID()}.${extension}`
    if (file) await service.storage.write(path, file, mimeType)
    const [{ id }] = await knex('attachments').insert({
      userId, path, mimeType, size: file?.length || 1, originalName: 'photo', ...columns
    }).returning('id')
    return { id, path }
  }
  const row = id => knex('attachments').where({ id }).first()
  const stored = async key => {
    const object = await service.storage.stat(key)
    return object && service.storage.read(key, object.etag)
  }
  const thumbnailKeys = path => ['100_100', '300_200'].map(size => `thumbnails/${path.replace(/\.\w+$/, '')}-${size}.webp`)
  const exists = async keys => (await Promise.all(keys.map(key => service.storage.stat(key)))).map(Boolean)
  async function clean (options) {
    const results = {}
    const totals = await cleanOldImages(service, { onResult: ({ id, ...result }) => { results[id] = result }, ...options })
    return { totals, results }
  }

  it('changes nothing unless told to', async () => {
    const { id, path } = await oldImage()
    const before = await row(id)
    const { totals } = await clean()
    expect(totals).to.deep.equal({ cleaned: 1, hiddenData: 1, skipped: 0, failed: 0 })
    expect(await row(id)).to.deep.equal(before)
    expect((await stored(path)).equals(photo)).to.equal(true)
    expect(await exists(thumbnailKeys(path))).to.deep.equal([false, false])
  })

  it('removes hidden data, adds thumbnails, and does so once', async () => {
    const { id, path } = await oldImage(photo, { metadata: { album: 'Summer' }, securityStatus: 'quarantined' })
    await clean({ apply: true })

    const result = await stored(path)
    expect((await sharp(result).metadata()).exif).to.equal(undefined)
    const { size, metadata, securityStatus } = await row(id)
    expect({ size, metadata, securityStatus }).to.deep.equal({
      size: result.length,
      metadata: {
        album: 'Summer',
        width: 800,
        height: 400,
        thumbnails: [{ size: '100_100', width: 100, height: 50 }, { size: '300_200', width: 300, height: 150 }]
      },
      securityStatus: 'quarantined'
    })
    expect(await exists(thumbnailKeys(path))).to.deep.equal([true, true])
    expect((await service.attachmentDAO.query().findById(id)).thumbnails()).to.have.lengthOf(2)

    expect((await clean({ apply: true })).totals.cleaned).to.equal(0)
  })

  it('goes by the content, and corrects the type', async () => {
    const png = await sharp(photo).png().toBuffer()
    const wrong = await oldImage(png)
    const alias = await oldImage(photo, { mimeType: 'image/jpg', extension: 'JPG' })
    await clean({ apply: true })
    expect((await row(wrong.id)).mimeType).to.equal('image/png')
    expect((await sharp(await stored(wrong.path)).metadata()).format).to.equal('png')
    expect((await row(alias.id)).mimeType).to.equal('image/jpeg')
    expect(await exists(thumbnailKeys(alias.path))).to.deep.equal([true, true])
  })

  it('leaves files alone that it cannot process, and continues', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')
    const damagedFile = photo.subarray(0, photo.length / 2)
    const damaged = await oldImage(damagedFile)
    const vector = await oldImage(svg, { mimeType: 'image/svg+xml', extension: 'svg' })
    const missing = await oldImage(null)
    const good = await oldImage()
    const { totals, results } = await clean({ apply: true })
    expect(totals).to.deep.equal({ cleaned: 1, hiddenData: 1, skipped: 3, failed: 0 })
    expect(results[missing.id].reason).to.equal('The file does not exist')
    expect(results[good.id].result).to.equal('cleaned')
    expect((await stored(damaged.path)).equals(damagedFile)).to.equal(true)
    expect((await stored(vector.path)).equals(svg)).to.equal(true)
  })

  it('ignores other files and unfinished uploads', async () => {
    await oldImage(Buffer.from('%PDF-1.4'), { mimeType: 'application/pdf', extension: 'pdf' })
    for (const securityStatus of ['pending_upload', 'verifying', 'rejected']) await oldImage(photo, { securityStatus })
    expect((await clean({ apply: true })).totals).to.deep.equal({ cleaned: 0, hiddenData: 0, skipped: 0, failed: 0 })
  })

  it('keeps the original when storage fails, and cleans it the next time', async () => {
    const { id, path } = await oldImage()
    const { storage } = service
    service.storage = Object.create(storage, {
      write: { value: (key, ...rest) => key.startsWith('thumbnails/') ? Promise.reject(new Error('Storage is down')) : storage.write(key, ...rest) }
    })
    const { totals, results } = await clean({ apply: true })
    service.storage = storage
    expect(totals.failed).to.equal(1)
    expect(results[id].reason).to.equal('Storage is down')
    expect((await stored(path)).equals(photo)).to.equal(true)
    expect((await clean({ apply: true })).totals.cleaned).to.equal(1)
  })

  it('does not bring back an image that is deleted meanwhile', async () => {
    const { id, path } = await oldImage()
    const { storage } = service
    service.storage = Object.create(storage, {
      read: { value: async (...args) => {
        const file = await storage.read(...args)
        await knex('attachments').where({ id }).del()
        await storage.remove(path)
        return file
      } }
    })
    const { totals } = await clean({ apply: true })
    service.storage = storage
    expect(totals.skipped).to.equal(1)
    expect(await exists([path, ...thumbnailKeys(path)])).to.deep.equal([false, false, false])
  })

  it('handles more images than one batch', async () => {
    const file = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } }).png().toBuffer()
    await Promise.all(Array.from({ length: 105 }, () => oldImage(file, { mimeType: 'image/png', extension: 'png' })))
    expect((await clean({ apply: true })).totals).to.deep.equal({ cleaned: 105, hiddenData: 0, skipped: 0, failed: 0 })
  })

  it('works from the command line', async () => {
    const { id, path } = await oldImage()
    let url = endpoint
    const run = (...args) => new Promise(resolve => execFile(process.execPath, ['scripts/clean-old-images.js', ...args], {
      env: { ...process.env, NODE_PATH: '.', S3_ENDPOINT: url }
    }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })))

    expect((await run('--aply')).code).to.equal(2)
    const check = await run()
    expect(check.stdout, check.stderr).to.include(`#${id} ${path}: would be cleaned, has hidden data`)
    expect(check.stdout).to.include('Nothing was changed')
    expect((await stored(path)).equals(photo)).to.equal(true)

    const applied = await run('--apply')
    expect(applied.stdout, applied.stderr).to.include('1 cleaned (1 with hidden data), 0 skipped, 0 failed')
    expect(applied.code).to.equal(0)
    expect((await sharp(await stored(path)).metadata()).exif).to.equal(undefined)
    expect((await run('--apply')).stdout).to.include('0 cleaned')

    url = 'http://127.0.0.1:1'
    const unreachable = await run('--apply')
    expect(unreachable.code).to.equal(1)
    expect(unreachable.stderr).to.include('Stopped: Cannot use S3 bucket')
  })
})
