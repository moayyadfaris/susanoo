const AppCompleteUploadHandler = require('handlers/v1/app/attachments/CompleteUploadHandler')

class CompleteUploadHandler extends AppCompleteUploadHandler {
  static get accessTag () {
    return 'web#attachments:create'
  }

  // Controllers require handlers to declare this method themselves
  static run (req) {
    return super.run(req)
  }
}

module.exports = CompleteUploadHandler
