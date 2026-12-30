const { createHash, timingSafeEqual } = require('crypto')
const { rateLimit } = require('express-rate-limit')

const MIN_PASSWORD_LENGTH = 12
const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS']

// Hashing gives both sides the same length, which timingSafeEqual requires
const hash = value => createHash('sha256').update(value).digest()

/**
 * Express middlewares that protect the queue dashboard with a username and password.
 * Throws when they are not configured: queued jobs contain one-time codes and
 * password reset links, so the dashboard must never run without a login.
 */
function createDashboardAuth ({ username, password }) {
  if (!username) {
    throw new Error('QUEUE_DASHBOARD_USER is required')
  }
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`QUEUE_DASHBOARD_PASSWORD is required and must have at least ${MIN_PASSWORD_LENGTH} characters`)
  }

  const expected = hash(`${username}:${password}`)

  // Only rejected logins count towards the limit
  const limitFailedLogins = rateLimit({
    windowMs: 60 * 1000,
    limit: 20,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (req, res) => res.statusCode !== 401,
    standardHeaders: true,
    legacyHeaders: false
  })

  function requireLogin (req, res, next) {
    const [, encoded = ''] = /^Basic (.+)$/i.exec(req.get('authorization') || '') || []
    if (timingSafeEqual(hash(Buffer.from(encoded, 'base64')), expected)) return next()

    res.set('WWW-Authenticate', 'Basic realm="Queue dashboard", charset="UTF-8"')
    res.status(401).send('Login required')
  }

  // Browsers attach the saved login to requests made by other websites too
  function refuseCrossSiteChanges (req, res, next) {
    const site = req.get('sec-fetch-site')
    if (SAFE_METHODS.includes(req.method) || !site || site === 'same-origin') return next()
    res.status(403).send('Cross-site request refused')
  }

  return [limitFailedLogins, requireLogin, refuseCrossSiteChanges]
}

module.exports = { createDashboardAuth }
