const config = require('config')
const UserService = require('./UserService')
const VerificationCodeService = require('../auth/VerificationCodeService')

function initializeUserServices(dependencies = {}, options = {}) {
  const userService = new UserService({
    userDAO: dependencies.userDAO,
    countryDAO: dependencies.countryDAO,
    attachmentDAO: dependencies.attachmentDAO,
    attachmentService: dependencies.attachmentService,
    notificationClient: dependencies.notificationClient,
    verificationCodes: new VerificationCodeService({
      redisClient: dependencies.redisClient,
      digits: config.otp.digits,
      ttl: config.otp.window
    }),
    logger: dependencies.logger,
    config: options.registration || {}
  })

  return {
    userService
  }
}

module.exports = {
  UserService,
  initializeUserServices
}
