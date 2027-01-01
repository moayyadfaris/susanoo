const {
  S3Client: AWSS3Client,
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand
} = require('@aws-sdk/client-s3')
const { createPresignedPost } = require('@aws-sdk/s3-presigned-post')
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner')

/**
 * The storage operations the application needs, on one S3 (compatible) bucket.
 * Every object is private: clients upload and download with short-lived signed requests.
 */
class S3Client {
  constructor ({ accessKeyId, secretAccessKey, region, bucket, endpoint }) {
    this.bucket = bucket
    this.client = new AWSS3Client({
      region,
      credentials: { accessKeyId, secretAccessKey },
      requestHandler: { requestTimeout: 30000, connectionTimeout: 5000 },
      maxAttempts: 3,
      // S3-compatible servers usually do not support bucket names as subdomains
      ...(endpoint && { endpoint, forcePathStyle: true })
    })
  }

  /**
   * A form POST with which a client can upload this key, and nothing else: S3 itself
   * rejects any other key, size or content type.
   */
  createUpload ({ key, contentType, size, expiresIn }) {
    return createPresignedPost(this.client, {
      Bucket: this.bucket,
      Key: key,
      Fields: { 'Content-Type': contentType },
      Conditions: [
        ['content-length-range', size, size],
        ['eq', '$Content-Type', contentType]
      ],
      Expires: expiresIn
    })
  }

  /** Size and version (ETag) of an object, or null when it does not exist */
  async stat (key) {
    try {
      const { ContentLength, ETag } = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }))
      return { size: ContentLength, etag: ETag }
    } catch (error) {
      if (error.$metadata?.httpStatusCode === 404) return null
      throw error
    }
  }

  /** The first bytes of exactly this version of an object */
  async readStart (key, bytes, etag) {
    const { Body } = await this.client.send(new GetObjectCommand({
      Bucket: this.bucket, Key: key, Range: `bytes=0-${bytes - 1}`, IfMatch: etag
    }))
    return Buffer.from(await Body.transformToByteArray())
  }

  /** All of exactly this version of an object */
  async read (key, etag) {
    const { Body } = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, IfMatch: etag }))
    return Buffer.from(await Body.transformToByteArray())
  }

  async write (key, body, contentType) {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }))
  }

  /** Copies exactly this version of an object, and stores the given content type with it */
  async copyVersion (from, to, etag, contentType) {
    await this.client.send(new CopyObjectCommand({
      Bucket: this.bucket,
      Key: to,
      CopySource: `${this.bucket}/${from}`,
      CopySourceIfMatch: etag,
      MetadataDirective: 'REPLACE',
      ContentType: contentType
    }))
  }

  /** Succeeds when the object does not exist */
  async remove (key) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }))
  }

  /** A temporary link to read an object; with a file name, browsers download it */
  signedUrl (key, { expiresIn, downloadAs }) {
    return getSignedUrl(this.client, new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ...(downloadAs && {
        ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(downloadAs)}`
      })
    }), { expiresIn })
  }

  async checkBucket () {
    await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }))
  }

  /** Whether an object changed between checking and using it */
  static isVersionMismatch (error) {
    return error.$metadata?.httpStatusCode === 412
  }
}

module.exports = S3Client
