const { expect } = require('chai')
const net = require('net')
const { RedisClient } = require('clients')
const logger = require('util/logger')

describe('RedisClient', () => {
  it('does not throw when the connection is lost and nobody listens for errors', async () => {
    let connections = 0
    // Accepts connections and drops them immediately, like a Redis server going away
    const server = net.createServer(socket => { connections++; socket.destroy() })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))

    const uncaught = []
    const listeners = process.listeners('uncaughtException')
    process.removeAllListeners('uncaughtException')
    process.on('uncaughtException', error => uncaught.push(error))
    try {
      const client = new RedisClient({ host: '127.0.0.1', port: server.address().port, logger, lazyConnect: true })
      client.connect().catch(() => {})
      await new Promise(resolve => setTimeout(resolve, 500))
      expect(connections).to.be.greaterThan(1) // it kept reconnecting
      expect(uncaught).to.deep.equal([])
    } finally {
      process.removeAllListeners('uncaughtException')
      listeners.forEach(listener => process.on('uncaughtException', listener))
      server.close()
    }
  })
})
