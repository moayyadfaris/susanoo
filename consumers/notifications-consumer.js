const config = require('../config')
const { emailClient, smsClient } = require('handlers/RootProvider')
const ResetPasswordEmail = require('notifications/ResetPasswordEmail')
const ResetPasswordSMS = require('notifications/ResetPasswordSMS')
const WelcomeEmail = require('notifications/WelcomeEmail')
const ChangeEmailEmail = require('notifications/ChangeEmailEmail')
const ResetPasswordEmailAdmin = require('notifications/ResetPasswordEmailAdmin')
const Queue = require('bull')
const { notificationType } = require('config')
const logger = require('../util/logger')
var queue = new Queue('notifications', config.queue.redisUrl)

// Returning a rejected promise makes Bull mark the job as failed
queue.process(1, async job => {
  // job.data contains the custom data passed when the job was created
  // job.id contains id of this job.
  switch (job.data.type) {
    case notificationType.resetPasswordSMS:
      await smsClient.send(new ResetPasswordSMS({ to: job.data.to, code: job.data.code, name: job.data.name }))
      break
    case notificationType.resetPasswordEmail:
      await emailClient.send(new ResetPasswordEmail({ to: job.data.to, code: job.data.code, name: job.data.name, lang: job.data.lang }))
      break
    case notificationType.resetPasswordEmailAdmin:
      // slackClient.send(new ResetPasswordSlack({ to: job.data.to, token: job.data.code, name: job.data.name }))
      await emailClient.send(new ResetPasswordEmailAdmin({ to: job.data.to, token: job.data.token, name: job.data.name }))
      break
    case notificationType.createUser:
      await emailClient.send(new WelcomeEmail({
        to: job.data.email,
        name: job.data.name,
        code: job.data.code,
        lang: job.data.lang,
        emailConfirmToken: job.data.emailConfirmToken
      }))
      logger.info('Welcome email, delivered', { to: job.data.email, ctx: 'notifications-consumer' })
      break
    case notificationType.changeEmail:
      await emailClient.send(new ChangeEmailEmail({ to: job.data.to, code: job.data.code }))
      break
    case notificationType.changeMobileNumber:
      break
    case notificationType.confirmEmail:
      await emailClient.send({
        from: config.email.from,
        to: job.data.to,
        subject: job.data.subject || 'Confirm your email',
        text: job.data.text || `Please confirm your email using this token: ${job.data.emailConfirmToken}`
      })
      break
    default:
      logger.warn('Unknown notification type', { jobId: job.id, type: job.data.type })
  }
  logger.info('Notification job processed', { jobId: job.id, type: job.data.type })
})
