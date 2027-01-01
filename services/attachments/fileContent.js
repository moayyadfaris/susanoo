/** Bytes needed from the start of a file to recognise its type */
const SNIFF_BYTES = 64 * 1024

const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/json': 'json'
}

const ALIASES = {
  'image/jpg': 'image/jpeg',
  'video/x-m4v': 'video/mp4'
}

// Files without a signature that can be recognised; accepted when they contain text
const TEXT_TYPES = ['text/plain', 'text/csv', 'application/json']

const normalizeType = type => ALIASES[type] || type

/**
 * Whether a type can be verified. Others are refused even when ALLOWED_MIME_TYPES lists
 * them; HTML and SVG in particular can run scripts when opened.
 */
const isSupportedType = type => Object.hasOwn(EXTENSIONS, normalizeType(type))

const extensionFor = type => EXTENSIONS[normalizeType(type)]

/** The type that the content of a file (or its start) shows, if it can be recognised */
async function detectType (content) {
  const { fileTypeFromBuffer } = await import('file-type')
  const detected = await fileTypeFromBuffer(content)
  return detected && normalizeType(detected.mime)
}

/** Whether the start of a file is what its declared type promises */
async function matchesDeclaredType (start, declaredType) {
  const type = normalizeType(declaredType)
  const detected = await detectType(start)

  if (!detected) return TEXT_TYPES.includes(type) && !start.includes(0)
  // Office files are ZIP archives; the part that tells them apart can be beyond the start
  if (detected === 'application/zip') return type.startsWith('application/vnd.openxmlformats-officedocument.')
  return detected === type
}

module.exports = { SNIFF_BYTES, detectType, extensionFor, isSupportedType, matchesDeclaredType, normalizeType }
