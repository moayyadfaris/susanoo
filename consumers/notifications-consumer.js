const { Worker, UnrecoverableError } = require('bullmq')
const Redis = require('ioredis')
const config = require('../config')
const { emailClient, smsClient, notificationClient, redisClient } = require('handlers/RootProvider')
const ResetPasswordEmail = require('notifications/ResetPasswordEmail')
const ResetPasswordSMS = require('notifications/ResetPasswordSMS')
const WelcomeEmail = require('notifications/WelcomeEmail')
const ChangeEmailEmail = require('notifications/ChangeEmailEmail')
const ResetPasswordEmailAdmin = require('notifications/ResetPasswordEmailAdmin')
const { notificationType } = config
const logger = require('../util/logger')

async function sendNotification ({ type, ...data }) {
  switch (type) {
    case notificationType.resetPasswordSMS:
      return smsClient.send(new ResetPasswordSMS(data))
    case notificationType.resetPasswordEmail:
      return emailClient.send(new ResetPasswordEmail(data))
    case notificationType.resetPasswordEmailAdmin:
      return emailClient.send(new ResetPasswordEmailAdmin(data))
    case notificationType.createUser:
      return emailClient.send(new WelcomeEmail(data))
    case notificationType.changeEmail:
      return emailClient.send(new ChangeEmailEmail(data))
    case notificationType.changeMobileNumber:
      logger.warn('Sending mobile number change codes is not implemented')
      return
    case notificationType.confirmEmail:
      return emailClient.send({
        from: config.email.from,
        to: data.to,
        subject: data.subject || 'Confirm your email',
        text: data.text || `Please confirm your email using this token: ${data.emailConfirmToken}`
      })
    default:
      throw new UnrecoverableError(`Unknown notification type: ${type}`)
  }
}

/**
 * The mail server permanently refused the message (SMTP 5xx), so a retry cannot succeed
 */
function isPermanentRejection (error) {
  return error.code === 'EENVELOPE' && error.responseCode >= 500
}

// Workers block on Redis, so BullMQ requires unlimited retries on their connection
const connection = new Redis(config.queue.redisUrl, { maxRetriesPerRequest: null })
connection.on('error', error => logger.error('Notifications consumer Redis error', { error: error.message }))

const worker = new Worker(config.queue.notificationsName, async job => {
  try {
    await sendNotification(job.data)
  } catch (error) {
    if (isPermanentRejection(error)) throw new UnrecoverableError(error.message)
    throw error
  }
}, { connection, prefix: config.queue.prefix })

worker.on('completed', job => {
  logger.info('Notification job completed', { jobId: job.id, type: job.name })
})
worker.on('failed', (job, error) => {
  logger.error('Notification job failed', {
    jobId: job?.id,
    type: job?.name,
    attempt: job?.attemptsMade,
    maxAttempts: job?.opts.attempts,
    error: error.message
  })
})
worker.on('error', error => logger.error('Notifications worker error', { error: error.message }))

// Let the current job finish, so a deploy does not send the same email twice
let shuttingDown = false
async function shutdown () {
  if (shuttingDown) return
  shuttingDown = true
  await worker.close()
  connection.disconnect()
  await notificationClient.close()
  await redisClient.shutdown?.()
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

module.exports = worker
