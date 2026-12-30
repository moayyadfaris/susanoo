require('dotenv').config()

const express = require('express')
const { createBullBoard } = require('@bull-board/api')
const { BullMQAdapter } = require('@bull-board/api/bullMQAdapter')
const { ExpressAdapter } = require('@bull-board/express')

const rootProvider = require('../handlers/RootProvider')
const logger = require('../util/logger')
const { createDashboardAuth } = require('./dashboardAuth')

async function startDashboard() {
  try {
    const dashboardAuth = createDashboardAuth({
      username: process.env.QUEUE_DASHBOARD_USER,
      password: process.env.QUEUE_DASHBOARD_PASSWORD
    })

    if (typeof rootProvider.init === 'function') {
      await rootProvider.init()
    }

    const queues = []
    const notificationQueue = rootProvider?.notificationClient?.getQueue?.()
    if (notificationQueue) {
      queues.push(new BullMQAdapter(notificationQueue))
    }

    if (!queues.length) {
      logger.warn('Bull Board startup skipped: no queues registered')
      return
    }

    const app = express()
    app.use(dashboardAuth)
    const serverAdapter = new ExpressAdapter()
    serverAdapter.setBasePath('/queues')

    createBullBoard({
      queues,
      serverAdapter
    })

    app.use('/queues', serverAdapter.getRouter())

    const port = Number(process.env.QUEUE_DASHBOARD_PORT || 3030)
    app.listen(port, () => {
      logger.info('Bull Board dashboard running', {
        port,
        path: '/queues',
        queues: queues.length
      })
    })
  } catch (error) {
    logger.error('Failed to start Bull Board dashboard', {
      error: error?.message,
      stack: error?.stack
    })
    process.exit(1)
  }
}

startDashboard()
