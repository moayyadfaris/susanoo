const net = require('net')

/**
 * Minimal SMTP server for tests. Recipients starting with "reject" are always refused;
 * those starting with "flaky" get a temporary error on the first attempt.
 */
function startFakeSmtpServer () {
  const messages = []
  let flakyAttempts = 0
  const server = net.createServer(socket => {
    let buffer = ''
    let inData = false
    const reply = line => socket.write(`${line}\r\n`)

    socket.on('error', () => {})
    socket.on('data', chunk => {
      buffer += chunk
      for (;;) {
        const terminator = inData ? '\r\n.\r\n' : '\r\n'
        const end = buffer.indexOf(terminator)
        if (end === -1) return
        const text = buffer.slice(0, end)
        buffer = buffer.slice(end + terminator.length)

        if (inData) {
          inData = false
          messages.push(text)
          reply('250 queued')
        } else if (/^EHLO/i.test(text)) reply('250-localhost\r\n250 AUTH PLAIN')
        else if (/^AUTH/i.test(text)) reply('235 ok')
        else if (/^RCPT TO:<reject/i.test(text)) reply('550 no such user')
        else if (/^RCPT TO:<flaky/i.test(text) && ++flakyAttempts === 1) reply('451 try again later')
        else if (/^DATA/i.test(text)) { inData = true; reply('354 go') }
        else if (/^QUIT/i.test(text)) { reply('221 bye'); socket.end() }
        else reply('250 ok')
      }
    })
    reply('220 localhost ESMTP')
  })

  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => resolve({
      port: server.address().port,
      messages,
      close: () => new Promise(done => server.close(done))
    }))
  })
}

module.exports = { startFakeSmtpServer }
