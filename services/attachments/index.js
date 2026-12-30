const AttachmentService = require('./AttachmentService')

function initializeAttachmentServices (dependencies = {}) {
  return {
    attachmentService: new AttachmentService({
      attachmentDAO: dependencies.attachmentDAO,
      logger: dependencies.logger
    })
  }
}

module.exports = { AttachmentService, initializeAttachmentServices }
