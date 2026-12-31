const { expect } = require('chai')
const axios = require('axios')
const Knex = require('knex')
const { startProcess, stopProcess } = require('tests/helpers/processes')

const TEST_PORT = process.env.TEST_APP_PORT || '4107'
const API = `http://127.0.0.1:${TEST_PORT}/api/v1`
const PASSWORD = 'Delete@Test123'
const http = axios.create({ validateStatus: () => true })

describe('User soft delete', function () {
  this.timeout(60000)

  const suffix = Date.now()
  const adminEmail = process.env.TEST_EMAIL || 'admin@susano.dev'
  let server, knex, admin, adminId
  let created = 0

  before(async () => {
    knex = Knex({ client: 'pg', connection: { ...require('config').knex.connection } })
    server = await startProcess('main.js', { APP_PORT: TEST_PORT, APP_HOST: '127.0.0.1' }, 'Server started successfully')
    const { data } = await login(adminEmail, process.env.TEST_PASSWORD || 'Admin@123')
    expect(data.success, JSON.stringify(data)).to.equal(true)
    admin = bearer(data)
    adminId = (await knex('users').where({ email: adminEmail }).first()).id
  })

  after(async () => {
    await stopProcess(server)
    if (!knex) return
    await knex('stories').where('title', 'like', `%${suffix}`).del()
    await knex('users').where('email', 'like', `soft-delete-${suffix}-%`).del()
    await knex.destroy()
  })

  const login = (email, password = PASSWORD, fingerprint = 'user-delete-test') =>
    http.post(`${API}/web/auth/login`, { email, password, fingerprint })
  const bearer = data => ({ Authorization: `Bearer ${data.data.accessToken}` })
  const remove = (id, headers = admin, params) => http.delete(`${API}/users/${id}`, { headers, params })
  const restore = (id, headers = admin) => http.post(`${API}/users/${id}/restore`, {}, { headers })
  const row = id => knex('users').where({ id }).first()

  async function createUser (extra = {}) {
    const index = created++
    const [user] = await knex('users').insert({
      name: `Soft delete ${index}`,
      role: 'ROLE_USER',
      email: `soft-delete-${suffix}-${index}@example.com`,
      mobileNumber: `96278${String(suffix).slice(-5)}${String(index).padStart(2, '0')}`,
      passwordHash: await require('helpers').authHelpers.makePasswordHashHelper(PASSWORD),
      isVerified: true,
      countryId: 108,
      ...extra
    }).returning('*')
    return user
  }

  async function signIn (user, device) {
    const { status, data } = await login(user.email, PASSWORD, device)
    expect(status, JSON.stringify(data)).to.equal(200)
    return bearer(data)
  }

  it('keeps the account but signs it out everywhere', async () => {
    const user = await createUser({ resetPasswordToken: 'token', resetPasswordCode: '1234', resetPasswordOTP: '1234' })
    const devices = [await signIn(user, 'user-delete-phone'), await signIn(user, 'user-delete-laptop')]
    for (const headers of devices) expect((await http.get(`${API}/users/current`, { headers })).status).to.equal(200)

    const response = await remove(user.id)
    expect(response.status, JSON.stringify(response.data)).to.equal(200)
    expect(response.data.data.id).to.equal(user.id)

    const deleted = await row(user.id)
    expect(deleted.deletedAt).to.be.an.instanceOf(Date)
    expect(deleted).to.include({
      deletedBy: adminId, email: user.email, isActive: true,
      resetPasswordToken: null, resetPasswordCode: null, resetPasswordOTP: null
    })
    expect(await knex('sessions').where({ userId: user.id })).to.have.lengthOf(0)
    for (const headers of devices) expect((await http.get(`${API}/users/current`, { headers })).status).to.equal(401)
  })

  it('answers a deleted user like an unknown one', async () => {
    const user = await createUser()
    expect((await http.get(`${API}/users/${user.id}`, { headers: admin })).status).to.equal(200)
    expect((await remove(user.id)).status).to.equal(200)

    const [deletedLogin, unknownLogin] = [await login(user.email), await login(`nobody-${suffix}@example.com`)]
    expect(deletedLogin.data.success).to.not.equal(true)
    expect(deletedLogin.status).to.equal(unknownLogin.status)
    expect(deletedLogin.data.message).to.equal(unknownLogin.data.message)
    expect((await http.get(`${API}/users/${user.id}`, { headers: admin })).status).to.equal(404)

    const reset = email => http.post(`${API}/web/users/send-reset-password-token`, { email })
    expect((await reset(user.email)).status).to.equal((await reset(`nobody-${suffix}@example.com`)).status)
    expect((await row(user.id)).resetPasswordToken).to.equal(null)
  })

  it('keeps the email address and phone number reserved', async () => {
    const user = await createUser()
    expect((await remove(user.id)).status).to.equal(200)
    const { data } = await http.post(`${API}/users/availability`, { email: user.email })
    expect(data.data.results[0].available).to.equal(false)

    const UserDAO = require('database/dao/UserDAO').bindKnex(knex)
    expect(await UserDAO.isEmailExist(user.email)).to.equal(true)
    expect(await UserDAO.isMobileNumberExist(user.mobileNumber)).to.equal(true)
  })

  it('keeps stories, without their author', async () => {
    const user = await createUser()
    const story = await http.post(`${API}/stories`, {
      title: `Story of a deleted user ${suffix}`, details: 'A story that is used to test user deletion.', type: 'STORY'
    }, { headers: await signIn(user) })
    expect(story.status, JSON.stringify(story.data)).to.equal(200)
    const { id } = story.data.data

    expect((await remove(user.id)).status).to.equal(200)
    const get = () => http.get(`${API}/stories/${id}`, { headers: admin, params: { include: 'owner' } })
    const response = await get()
    expect(response.status, JSON.stringify(response.data)).to.equal(200)
    expect(response.data.data.owner ?? null).to.equal(null)
    expect((await http.get(`${API}/stories`, { headers: admin })).status).to.equal(200)

    expect((await restore(user.id)).status).to.equal(200)
    expect((await get()).data.data.owner.id).to.equal(user.id)
  })

  it('restores a user, who can then log in again', async () => {
    const user = await createUser()
    const oldSession = await signIn(user)
    expect((await remove(user.id)).status).to.equal(200)

    const response = await restore(user.id)
    expect(response.status, JSON.stringify(response.data)).to.equal(200)
    expect(await row(user.id)).to.include({ deletedAt: null, deletedBy: null })
    expect((await http.get(`${API}/users/current`, { headers: oldSession })).status).to.equal(401)
    await signIn(user)
  })

  it('does not reactivate a user that was disabled before', async () => {
    const user = await createUser({ isActive: false })
    expect((await remove(user.id)).status).to.equal(200)
    expect((await restore(user.id)).status).to.equal(200)
    expect((await row(user.id)).isActive).to.equal(false)
    expect((await login(user.email)).status).to.equal(403)
  })

  it('lists deleted users only on request', async () => {
    const user = await createUser()
    expect((await remove(user.id)).status).to.equal(200)
    const list = async filter => {
      const response = await http.get(`${API}/users`, { headers: admin, params: { search: user.email, filter } })
      expect(response.status, JSON.stringify(response.data)).to.equal(200)
      return response.data.data
    }
    expect(await list()).to.have.lengthOf(0)
    const deleted = await list(JSON.stringify({ isDeleted: true }))
    expect(deleted.map(item => item.id)).to.deep.equal([user.id])
    expect(deleted[0].deletedAt).to.be.a('string')
    expect(deleted[0]).to.not.have.property('passwordHash')
  })

  it('repeats safely, and signs out sessions that were left behind', async () => {
    const user = await createUser()
    expect((await remove(user.id)).status).to.equal(200)
    const { deletedAt } = await row(user.id)
    await knex('sessions').insert({
      userId: user.id, refreshToken: '6f1f5a0e-8c43-4f0e-9d3a-0d2f5b7c9e11', fingerprint: 'left-behind', expiredAt: Date.now() + 60000
    })
    expect((await remove(user.id)).status).to.equal(200)
    expect((await row(user.id)).deletedAt).to.deep.equal(deletedAt)
    expect(await knex('sessions').where({ userId: user.id })).to.have.lengthOf(0)
  })

  it('refuses users who may not delete or restore', async () => {
    const target = await createUser()
    for (const role of ['ROLE_USER', 'ROLE_EDITOR', 'ROLE_ADMIN']) {
      const headers = await signIn(await createUser({ role }))
      expect((await remove(target.id, headers)).status, role).to.equal(403)
      expect((await restore(target.id, headers)).status, role).to.equal(403)
    }
    expect((await remove(target.id, {})).status).to.equal(403)
    expect((await restore(target.id, {})).status).to.equal(403)
    expect((await row(target.id)).deletedAt).to.equal(null)
  })

  it('refuses your own account, unknown users and unsupported options', async () => {
    expect((await remove(adminId)).status).to.equal(403)
    expect((await row(adminId)).deletedAt).to.equal(null)

    const unknown = '00000000-0000-4000-8000-000000000000'
    expect((await remove(unknown)).status).to.equal(404)
    expect((await restore(unknown)).status).to.equal(404)

    const user = await createUser()
    expect((await restore(user.id)).status).to.equal(404)
    expect((await remove(user.id, admin, { force: true })).status).to.equal(400)
    expect((await row(user.id)).deletedAt).to.equal(null)
  })
})
