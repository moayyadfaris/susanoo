const http = require('http')
const path = require('path')

/**
 * Records text messages instead of sending them. Numbers ending in 0000 are refused as invalid.
 * Start the process that sends messages with the returned env.
 */
async function startFakeTwilio () {
  const messages = []
  const attempts = []
  const server = http.createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const { To: to, From: from, Body: text } = Object.fromEntries(new URLSearchParams(body))
    attempts.push(to)
    const refused = to.endsWith('0000')
    if (!refused) messages.push({ to, from, text })
    res.writeHead(refused ? 400 : 201, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(refused ? { code: 21211, message: 'Invalid \'To\' Phone Number', status: 400 } : { sid: 'SM1', status: 'queued' }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))

  return {
    messages,
    attempts,
    env: {
      FAKE_TWILIO_URL: `http://127.0.0.1:${server.address().port}`,
      NODE_OPTIONS: `--require ${JSON.stringify(path.join(__dirname, 'redirectTwilio.js'))}`
    },
    close: () => new Promise(resolve => {
      server.close(resolve)
      server.closeAllConnections()
    })
  }
}

module.exports = { startFakeTwilio }
