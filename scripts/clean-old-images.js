/**
 * Removes hidden data from images that were uploaded before uploads were processed, and creates
 * their thumbnails. Only reports what would change, unless started with --apply.
 */
require('dotenv').config()
const Knex = require('knex')
const config = require('config')
const AttachmentDAO = require('database/dao/AttachmentDAO')
const { AttachmentService } = require('services/attachments')
const cleanOldImages = require('services/attachments/cleanOldImages')

async function main (args) {
  if (args.some(arg => arg !== '--apply')) {
    console.error('Usage: npm run images:clean [-- --apply]')
    return 2
  }
  const apply = args.includes('--apply')
  const knex = Knex({ client: 'pg', connection: config.knex.connection })
  try {
    const service = new AttachmentService({ attachmentDAO: AttachmentDAO.bindKnex(knex), s3: config.s3 })
    await service.storage.checkBucket().catch(error => {
      const status = error.$metadata?.httpStatusCode
      throw new Error(`Cannot use S3 bucket ${config.s3.bucket}: ${status ? `HTTP ${status}` : error.message || error.code || error.name}`)
    })
    console.log(`${apply ? 'Cleaning' : 'Checking'} old images in bucket ${config.s3.bucket}, database ${config.knex.connection.database}`)

    const cleaned = apply ? 'cleaned' : 'would be cleaned'
    const totals = await cleanOldImages(service, {
      apply,
      onResult: ({ id, path, result, hiddenData, reason }) => console.log(
        `#${id} ${path}: ${result === 'cleaned' ? cleaned + (hiddenData ? ', has hidden data' : '') : `${result}: ${reason}`}`)
    })
    console.log(`${totals.cleaned} ${cleaned} (${totals.hiddenData} with hidden data), ${totals.skipped} skipped, ${totals.failed} failed`)
    if (!apply) console.log('Nothing was changed. To replace the images: npm run images:clean -- --apply')
    return totals.failed ? 1 : 0
  } finally {
    await knex.destroy()
  }
}

main(process.argv.slice(2))
  .catch(error => {
    console.error(`Stopped: ${error.message || error.name}`)
    return 1
  })
  .then(code => process.exit(code))
