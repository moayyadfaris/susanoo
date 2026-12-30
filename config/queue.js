const { BaseConfig } = require('../core/lib/BaseConfig')
const logger = require('../util/logger')
class QueueConfig extends BaseConfig {
  constructor () {
    super()

    this.redisUrl = this.set('QUEUE_REDIS_HOST', this.joi.string().required())
    this.notificationsName = 'notifications'
    // Differs from the default "bull" prefix: Bull 4 and BullMQ store jobs in incompatible formats
    this.prefix = 'susanoo'
    this.defaultJobOptions = {
      attempts: 5,
      backoff: { type: 'exponential', delay: 5000 }, // 5s, 10s, 20s, 40s
      // Payloads contain one-time codes, so completed jobs are not kept for long
      removeOnComplete: { age: 3600, count: 1000 },
      removeOnFail: { age: 7 * 24 * 3600, count: 5000 }
    }
  }
  async init () {
    logger.debug(`${this.constructor.name}: Initialization finish...`)
  }
}

module.exports = new QueueConfig()
