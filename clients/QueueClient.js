/**
 * https://docs.bullmq.io
 */

const $ = Symbol('private scope')
const { Queue } = require('bullmq')
const Redis = require('ioredis')
const { assert, AbstractLogger } = require('backend-core')

class QueueClient {
  constructor (options = {}) {
    assert.string(options.url, { notEmpty: true })
    assert.string(options.name, { notEmpty: true })
    assert.string(options.prefix, { notEmpty: true })
    assert.object(options.defaultJobOptions)
    assert.instanceOf(options.logger, AbstractLogger)

    // Fail fast: a request must not hang while Redis is unavailable
    const connection = new Redis(options.url, {
      maxRetriesPerRequest: 1,
      connectTimeout: 5000
    })
    connection.on('error', error => {
      options.logger.error('Queue Redis connection error', { queue: options.name, error: error.message })
    })

    const client = new Queue(options.name, {
      connection,
      prefix: options.prefix,
      defaultJobOptions: options.defaultJobOptions
    })
    client.on('error', error => {
      options.logger.error('Queue error', { queue: options.name, error: error.message })
    })

    this[$] = { client, connection, logger: options.logger }

    this[$].logger.debug(`${this.constructor.name} constructed...`)
  }

  /**
   * Add a job. Always await it: it rejects when the job could not be stored.
   * @param {Object} data - job payload; data.type is used as the job name
   * @param {Object} options - overrides for the default job options
   */
  async enqueue (data, options) {
    assert.object(data, { required: true })
    assert.string(data.type, { required: true, notEmpty: true })
    return this[$].client.add(data.type, data, options)
  }

  getQueue () {
    return this[$].client
  }

  async close () {
    await this[$].client.close()
    this[$].connection.disconnect()
  }
}

module.exports = QueueClient
