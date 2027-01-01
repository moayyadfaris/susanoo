const { expect } = require('chai')
const Knex = require('knex')
const axios = require('axios')
const sharp = require('sharp')
const config = require('config')
const { startFakeS3 } = require('tests/helpers/fakeS3')

describe('Image processing', function () {
  this.timeout(60000)

  let fakeS3, knex, service, AttachmentDAO, userId, image

  before(async () => {
    // Set TEST_S3_ENDPOINT (and the S3_* credentials) to run these tests against a real server
    if (!process.env.TEST_S3_ENDPOINT) fakeS3 = await startFakeS3()
    knex = Knex({ client: 'pg', connection: { ...config.knex.connection } })
    const S3Client = require('clients/S3Client')
    const { AttachmentService } = require('services/attachments')
    AttachmentDAO = require('database/dao/AttachmentDAO').bindKnex(knex)
    const client = new S3Client({ ...config.s3, endpoint: process.env.TEST_S3_ENDPOINT || fakeS3.endpoint })
    service = new AttachmentService({
      attachmentDAO: AttachmentDAO,
      s3: { client, thumbnailSizes: ['100_100', '300_200'], getMaxSizeForType: () => 5 * 1024 * 1024 }
    })
    ;[{ id: userId }] = await knex('users').insert({
      name: 'Image test', role: 'ROLE_USER', email: `images-${Date.now()}@example.com`, passwordHash: 'x', mobileNumber: `9627${Date.now()}`
    }).returning('id')
    image = sharp({ create: { width: 800, height: 400, channels: 3, background: 'red' } })
  })

  after(async () => {
    if (knex) {
      await knex('users').where({ id: userId }).del()
      await knex.destroy()
    }
    await fakeS3?.close()
  })

  async function start (file, mimeType, options = {}) {
    const { attachmentId, upload } = await service.startUpload({
      userId, originalName: 'photo', mimeType, size: file.length, ...options
    })
    const form = new FormData()
    for (const [name, value] of Object.entries(upload.fields)) form.append(name, value)
    form.append('file', new Blob([file]), 'file')
    await axios.post(upload.url, form)
    return attachmentId
  }
  const complete = attachmentId => service.completeUpload({ userId, attachmentId })
  const upload = async (...args) => complete(await start(...args))
  const row = id => knex('attachments').where({ id }).first()
  const stored = async key => {
    const { etag } = await service.storage.stat(key)
    return service.storage.read(key, etag)
  }
  const thumbnailKeys = path => ['100_100', '300_200'].map(size => `thumbnails/${path.replace(/\.\w+$/, '')}-${size}.webp`)
  const exists = async keys => (await Promise.all(keys.map(key => service.storage.stat(key)))).map(Boolean)
  const failure = promise => promise.then(() => null, error => error)

  const withSecrets = pipeline => pipeline
    .withExif({ IFD0: { Make: 'SecretCamera' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '31/1 57/1 0/1' } })
    .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><secretxmp/></x:xmpmeta>')

  for (const format of ['jpeg', 'png', 'webp']) {
    it(`removes location, camera and other hidden data from ${format} files`, async () => {
      const file = Buffer.concat([await withSecrets(image.clone().toFormat(format)).toBuffer(), Buffer.from('SecretTrailer')])
      const before = await sharp(file).metadata()
      expect(before.exif, 'the test image has EXIF data').to.be.an.instanceOf(Buffer)

      const { id } = await upload(file, `image/${format}`)
      const { path, size } = await row(id)
      for (const key of [path, ...thumbnailKeys(path)]) {
        const result = await stored(key)
        const metadata = await sharp(result).metadata()
        expect([metadata.exif, metadata.xmp, metadata.iptc]).to.deep.equal([undefined, undefined, undefined])
        for (const secret of ['SecretCamera', 'secretxmp', 'SecretTrailer']) expect(result.includes(secret), secret).to.equal(false)
      }
      const main = await stored(path)
      expect((await sharp(main).metadata()).format).to.equal(format)
      expect(size).to.equal(main.length)
    })
  }

  it('turns photos upright, because the orientation is hidden data too', async () => {
    const file = await image.clone().jpeg().withMetadata({ orientation: 6 }).toBuffer()
    const { id } = await upload(file, 'image/jpeg')
    const { path } = await row(id)
    expect(await sharp(await stored(path)).metadata()).to.include({ width: 400, height: 800 })
    expect(await sharp(await stored(thumbnailKeys(path)[1])).metadata()).to.include({ width: 100, height: 200 })
  })

  it('returns working, private links to thumbnails that fit the configured sizes', async () => {
    const { id, thumbnails } = await upload(await image.clone().jpeg().toBuffer(), 'image/jpeg')
    expect(thumbnails.map(({ size, dimensions }) => [size, dimensions])).to.deep.equal([
      ['100_100', { width: 100, height: 50 }],
      ['300_200', { width: 300, height: 150 }]
    ])
    for (const { path, dimensions } of thumbnails) {
      expect(path).to.include('X-Amz-Signature')
      // Links use the configured endpoint, not the one of the test storage
      const [key] = path.match(/thumbnails\/[^?]+/)
      expect(await sharp(await stored(key)).metadata()).to.include({ format: 'webp', ...dimensions })
    }
    const loaded = (await AttachmentDAO.query().findById(id)).toJSON()
    expect(loaded.thumbnails).to.have.lengthOf(2)
  })

  it('does not enlarge small images', async () => {
    const { thumbnails } = await upload(await image.clone().resize(40, 20).png().toBuffer(), 'image/png')
    expect(thumbnails.map(({ dimensions }) => dimensions.width)).to.deep.equal([40, 40])
  })

  it('keeps animations and transparency', async () => {
    const frames = await Promise.all(['red', 'blue', 'lime'].map(background =>
      sharp({ create: { width: 60, height: 60, channels: 4, background } }).png().toBuffer()))
    const animation = await sharp(frames, { join: { animated: true } }).gif().toBuffer()
    const animated = await row((await upload(animation, 'image/gif')).id)
    expect((await sharp(await stored(animated.path)).metadata()).pages).to.equal(3)

    const transparent = await sharp({ create: { width: 200, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer()
    const { path } = await row((await upload(transparent, 'image/png')).id)
    for (const key of [path, thumbnailKeys(path)[0]]) {
      expect((await sharp(await stored(key)).stats()).isOpaque, key).to.equal(false)
    }
  })

  it('rejects damaged images, and small files that unpack to huge ones', async () => {
    const photo = await sharp({ create: { width: 800, height: 400, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 30 } } }).jpeg().toBuffer()
    const damaged = photo.subarray(0, photo.length / 2)
    const huge = await sharp({ create: { width: 12000, height: 12000, channels: 3, background: 'red' } }).png().toBuffer()
    const hugeWebp = await sharp({ create: { width: 5100, height: 5100, channels: 3, background: 'red' } }).webp({ effort: 0 }).toBuffer()
    for (const [file, type] of [[damaged, 'image/jpeg'], [huge, 'image/png'], [hugeWebp, 'image/webp']]) {
      const id = await start(file, type)
      expect((await failure(complete(id)))?.status).to.equal(422)
      const { path, securityStatus } = await row(id)
      expect(securityStatus).to.equal('rejected')
      expect(await exists([`incoming/${path}`, path, ...thumbnailKeys(path)])).to.deep.equal([false, false, false, false])
    }
  })

  it('can be repeated when storage fails half way', async () => {
    const id = await start(await image.clone().jpeg().toBuffer(), 'image/jpeg')
    const { storage } = service
    service.storage = Object.create(storage, { write: { value: async () => { throw new Error('Storage is down') } } })
    const error = await failure(complete(id))
    service.storage = storage
    expect(error?.message).to.include('Storage is down')
    expect((await row(id)).securityStatus).to.equal('pending_upload')
    expect((await complete(id)).thumbnails).to.have.lengthOf(2)
  })

  it('deletes thumbnails together with the image', async () => {
    const file = await image.clone().jpeg().toBuffer()
    const profile = await row((await upload(file, 'image/jpeg', { category: 'profile_image' })).id)
    const abandonedId = await start(file, 'image/jpeg')
    const abandoned = await row(abandonedId)
    await Promise.all(thumbnailKeys(abandoned.path).map(key => service.storage.write(key, file, 'image/webp')))
    await knex('attachments').where({ id: abandonedId }).update({ updatedAt: new Date(Date.now() - 25 * 3600 * 1000) })

    await service.removeProfileImage(profile.id, userId)
    await service.removeAbandonedUploads()
    for (const { path } of [profile, abandoned]) {
      expect(await exists([path, ...thumbnailKeys(path)])).to.deep.equal([false, false, false])
    }
  })

  it('processes many images at once', async () => {
    const file = await image.clone().jpeg().toBuffer()
    const results = await Promise.all(Array.from({ length: 12 }, () => upload(file, 'image/jpeg')))
    expect(results.every(({ thumbnails }) => thumbnails.length === 2)).to.equal(true)
  })
})
