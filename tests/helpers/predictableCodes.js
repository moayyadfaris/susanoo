const crypto = require('crypto')

/**
 * The codes earlier versions accepted: TOTP with the email address as the key, so anyone could calculate them.
 */
module.exports = (email, digits = 4) => [30, 300].map(step => {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / step)))
  const hash = crypto.createHmac('sha1', email).update(counter).digest()
  const number = hash.readUInt32BE(hash[19] & 15) & 0x7fffffff
  return String(number % 10 ** digits).padStart(digits, '0')
})
