const sharp = require('sharp')

// Phones take photos of up to 50 megapixels (more only in special modes). A small file can unpack
// to an image that fills the memory, so the limit is on pixels, counting all frames of an animation.
const MAX_PIXELS = 60e6
// Saving a large WebP image needs twice the memory of the other formats
const MAX_WEBP_FRAME_PIXELS = 25e6
const TIMEOUT = { seconds: 30 }
// The largest photos need about 700 MB while they are processed, and pm2 restarts a process at 1 GB
const MAX_PARALLEL = 1

const FORMATS = {
  'image/jpeg': image => image.jpeg({ quality: 90 }),
  'image/png': image => image.png(),
  'image/gif': image => image.gif(),
  'image/webp': image => image.webp({ quality: 90 })
}

class InvalidImageError extends Error {}

const isProcessable = mimeType => Object.hasOwn(FORMATS, mimeType)

let running = 0
const waiting = []

/** Runs a task that holds an image in memory, after waiting for its turn */
async function takeTurn (task) {
  if (running >= MAX_PARALLEL) await new Promise(resolve => waiting.push(resolve))
  else running++
  try {
    return await task()
  } finally {
    // The next task takes over this place
    if (waiting.length) waiting.shift()()
    else running--
  }
}

const parseSize = size => size.split('_').map(Number)

/**
 * Creates a clean copy of an image and its thumbnails. Everything except the pixels and the colour
 * profile is left out: location, camera, dates, comments, and data hidden after the image.
 * @param {Buffer} file
 * @param {string} mimeType
 * @param {string[]} sizes - such as 128_128; thumbnails fit into these and are never enlarged
 */
async function processImage (file, mimeType, sizes) {
  const open = options => sharp(file, { limitInputPixels: MAX_PIXELS, failOn: 'error', autoOrient: true, ...options })
    .timeout(TIMEOUT)
  try {
    if (mimeType === 'image/webp') {
      const { width, height } = await open().metadata()
      if (width * height > MAX_WEBP_FRAME_PIXELS) throw new Error('WebP image exceeds pixel limit')
    }
    const { data, info } = await FORMATS[mimeType](open({ animated: true }).keepIccProfile()).toBuffer({ resolveWithObject: true })
    const thumbnails = []
    for (const size of sizes) {
      const [width, height] = parseSize(size)
      const thumbnail = await open()
        .resize({ width, height, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer({ resolveWithObject: true })
      thumbnails.push({ size, width: thumbnail.info.width, height: thumbnail.info.height, data: thumbnail.data })
    }
    return { data, width: info.width, height: info.pageHeight || info.height, thumbnails }
  } catch (error) {
    throw new InvalidImageError(error.message, { cause: error })
  }
}

/** Whether an image that can be read contains metadata such as location, camera, dates or comments */
async function hasHiddenData (file) {
  const { exif, xmp, iptc, comments } = await sharp(file, { limitInputPixels: false }).metadata()
  return Boolean(exif || xmp || iptc || comments?.length)
}

module.exports = { InvalidImageError, hasHiddenData, isProcessable, processImage, takeTurn }
