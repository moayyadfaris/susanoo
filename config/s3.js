const { BaseConfig } = require('../core/lib/BaseConfig')
const logger = require('../util/logger')
const S3Client = require('../clients/S3Client')

const MB = 1024 * 1024

class S3Config extends BaseConfig {
  constructor () {
    super()

    this.accessKeyId = this.set('S3_ACCESS', this.joi.string().required())
    this.secretAccessKey = this.set('S3_SECRET', this.joi.string().required())
    this.region = this.set('S3_REGION', this.joi.string(), 'eu-west-1')
    this.bucket = this.set('S3_BUCKET', this.joi.string().required())
    // Only for S3-compatible servers; empty means AWS
    this.endpoint = this.set('S3_ENDPOINT', this.joi.string().uri().allow(''), '')
    // Only used for the thumbnails and streams of videos, which an external process creates
    this.baseUrl = this.set('S3_BASE_URL', this.joi.string().required()).replace(/\/$/, '') + '/'

    this.mimeTypes = this.setList('ALLOWED_MIME_TYPES')
    this.thumbnailSizes = this.setList('ALLOWED_THUMBNAIL_SIZES')
    this.videoMimeTypes = this.setList('VIDEO_MIME_TYPES')
    this.videoStreamTypes = this.setList('VIDEO_STREAM_TYPES')

    // Size limits in bytes
    this.maxFileSize = this.setSize('MAX_FILE_SIZE', 10 * MB)
    this.maxImageSize = this.setSize('MAX_IMAGE_SIZE', 5 * MB)
    this.maxVideoSize = this.setSize('MAX_VIDEO_SIZE', 100 * MB)

    this.client = new S3Client({
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      region: this.region,
      bucket: this.bucket,
      endpoint: this.endpoint
    })
  }

  setList (env) {
    return this.set(env, this.joi.string().required()).split(',').map(item => item.trim())
  }

  // Environment values are strings
  setSize (env, defaultValue) {
    return Number(this.set(env, this.joi.number().integer().positive(), defaultValue))
  }

  getMaxSizeForType (mimeType) {
    if (this.videoMimeTypes.includes(mimeType)) return this.maxVideoSize
    if (mimeType.startsWith('image/')) return this.maxImageSize
    return this.maxFileSize
  }

  async init () {
    // Not awaited: the API is useful without storage
    this.client.checkBucket()
      .then(() => logger.info('S3 bucket is reachable', { bucket: this.bucket }))
      .catch(error => logger.warn('S3 bucket is not reachable', { bucket: this.bucket, error: error.message || error.name }))
    logger.debug(`${this.constructor.name}: Initialization finish...`)
  }
}

module.exports = new S3Config()
