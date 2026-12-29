const { expect } = require('chai')
const config = require('config')

describe('upload config', () => {
  it('exposes file size limits as integers, as multer requires', () => {
    const { maxFileSize, maxImageSize, maxVideoSize, multerConfig } = config.s3
    for (const limit of [maxFileSize, maxImageSize, maxVideoSize, multerConfig.limits.fileSize]) {
      expect(Number.isInteger(limit)).to.equal(true)
    }
  })
})
