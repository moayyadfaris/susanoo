const AppUploadProfileImageHandler = require('handlers/v1/app/users/UploadProfileImageHandler')

class UploadProfileImageHandler extends AppUploadProfileImageHandler {
  static get accessTag () {
    return 'web#users:upload-profile-image'
  }

  // Controllers require handlers to declare this method themselves
  static run (req) {
    return super.run(req)
  }
}

module.exports = UploadProfileImageHandler
