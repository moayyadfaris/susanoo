const { expect } = require('chai')
const config = require('config')
const { extensionFor, isSupportedType, matchesDeclaredType } = require('services/attachments/fileContent')

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const ftyp = brand => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}`), Buffer.alloc(12)])
const zip = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(60)])
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60)])

describe('file content', () => {
  const accepted = [
    ['image/jpeg', jpeg],
    ['image/jpg', jpeg],
    ['video/mp4', ftyp('isom')],
    ['video/quicktime', ftyp('qt  ')],
    ['video/3gpp', ftyp('3gp4')],
    ['application/pdf', Buffer.from('%PDF-1.4\n')],
    [DOCX, zip],
    ['text/plain', Buffer.from('مرحبا')]
  ]
  for (const [type, content] of accepted) {
    it(`accepts ${type}`, async () => expect(await matchesDeclaredType(content, type)).to.equal(true))
  }

  const refused = [
    ['image/png', jpeg],
    ['application/pdf', zip],
    ['image/png', Buffer.from('<html></html>')],
    ['image/jpeg', Buffer.alloc(0)],
    ['text/plain', Buffer.from([1, 0, 2])]
  ]
  for (const [type, content] of refused) {
    it(`refuses other content declared as ${type}`, async () => expect(await matchesDeclaredType(content, type)).to.equal(false))
  }

  it('does not support types that can run scripts', () => {
    for (const type of ['image/svg+xml', 'text/html', 'application/xml', 'constructor']) {
      expect(isSupportedType(type)).to.equal(false)
    }
  })

  it('supports every type that is allowed by the configuration', () => {
    for (const type of config.s3.mimeTypes) expect(extensionFor(type), type).to.be.a('string')
  })
})
