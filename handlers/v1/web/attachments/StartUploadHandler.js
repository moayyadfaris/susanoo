const AppStartUploadHandler = require('handlers/v1/app/attachments/StartUploadHandler')

class StartUploadHandler extends AppStartUploadHandler {
  static get accessTag () {
    return 'web#attachments:create'
  }

  // Controllers require handlers to declare this method themselves
  static run (req) {
    return super.run(req)
  }
}

module.exports = StartUploadHandler
