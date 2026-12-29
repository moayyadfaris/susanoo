const { expect } = require('chai')
const { execFileSync } = require('child_process')
const path = require('path')
const { errorCodes, ErrorWrapper } = require('backend-core')
const RoleAnonymousAccess = require('acl/permissions/RoleAnonymousAccess')

const ROOT = path.join(__dirname, '..', '..')

describe('error handling', () => {
  it('defines every error code referenced in the codebase', () => {
    const output = execFileSync(
      'git', ['grep', '-hoE', 'errorCodes\\.[A-Z_]+', '--', '*.js', ':!public', ':!tests'],
      { cwd: ROOT, encoding: 'utf8' }
    )
    const used = [...new Set(output.trim().split('\n').map(line => line.split('.')[1]))]
    expect(used.filter(code => !errorCodes[code])).to.deep.equal([])
  })

  it('ErrorWrapper honours statusCode as an alias of status', () => {
    expect(new ErrorWrapper({ message: 'x', statusCode: 404 }).status).to.equal(404)
    expect(new ErrorWrapper({ message: 'x', status: 409, statusCode: 404 }).status).to.equal(409)
    expect(new ErrorWrapper({ message: 'x' }).status).to.equal(500)
  })

  it('does not let anonymous callers list users', () => {
    expect(RoleAnonymousAccess.can['users:list']).to.not.equal(true)
  })

  it('does not let anonymous callers remove users', () => {
    expect(RoleAnonymousAccess.can['users:remove']).to.not.equal(true)
  })
})
