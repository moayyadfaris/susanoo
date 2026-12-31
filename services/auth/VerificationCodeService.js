const crypto = require('crypto')
const { ErrorWrapper, errorCodes } = require('backend-core')

const MAX_ATTEMPTS = 5
const MAX_CODES_PER_HOUR = 5

/**
 * Random single-use codes that prove a user can read messages sent to an email address or mobile number.
 * Only the latest code of a user and purpose is valid. The code is stored with the target it is sent to,
 * so it cannot confirm another one.
 */
class VerificationCodeService {
  constructor ({ redisClient, digits, ttl }) {
    this.redisClient = redisClient
    this.digits = digits
    this.ttl = ttl
  }

  key (purpose, userId) {
    return `verification-code:${purpose}:${userId}`
  }

  // Counts in Redis, so that parallel requests and several servers share one limit
  async count (key, ttl) {
    const count = await this.redisClient.incr(key)
    await this.redisClient.expire(key, ttl)
    return count
  }

  async create ({ purpose, userId, target, digits = this.digits }) {
    const key = this.key(purpose, userId)
    const hour = Math.floor(Date.now() / 3600000)
    if (await this.count(`${key}:sent:${hour}`, 3600) > MAX_CODES_PER_HOUR) {
      throw new ErrorWrapper({ ...errorCodes.TOO_MANY_REQUESTS, layer: 'VerificationCodeService.create' })
    }

    const code = String(crypto.randomInt(10 ** digits)).padStart(digits, '0')
    await this.redisClient.setKey(key, { id: crypto.randomUUID(), code, target }, { ttl: this.ttl })
    return code
  }

  async cancel ({ purpose, userId }) {
    await this.redisClient.removeKey(this.key(purpose, userId))
  }

  /**
   * @returns {Promise<string>} the target the code was sent to
   */
  async use ({ purpose, userId, code }) {
    const key = this.key(purpose, userId)
    const stored = await this.redisClient.getKey(key)
    const valid = stored &&
      await this.count(`${key}:attempts:${stored.id}`, this.ttl) <= MAX_ATTEMPTS &&
      stored.code === code &&
      await this.redisClient.removeKey(key) === 1 // only one of several parallel requests removes it
    if (!valid) {
      throw new ErrorWrapper({ ...errorCodes.WRONG_OTP_CONFIRM_TOKEN, layer: 'VerificationCodeService.use' })
    }
    return stored.target
  }
}

module.exports = VerificationCodeService
