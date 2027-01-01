const crypto = require('crypto')
const http = require('http')

/**
 * In-memory S3 server with the behaviour that uploads rely on: the conditions of a signed
 * form POST, object versions (ETags), conditional reads and copies. It only checks that
 * other requests are signed, not whether the signature is right.
 */
async function startFakeS3 () {
  const objects = new Map() // '/bucket/key' -> { body, type, etag }

  const put = (path, body, type) =>
    objects.set(path, { body, type, etag: `"${crypto.createHash('md5').update(body).digest('hex')}"` })

  async function formPost (path, req, body) {
    const form = await new Response(body, { headers: { 'content-type': req.headers['content-type'] } }).formData()
    const policy = JSON.parse(Buffer.from(form.get('Policy'), 'base64'))
    const file = Buffer.from(await form.get('file').arrayBuffer())
    const allowed = new Date(policy.expiration) > new Date() && policy.conditions.every(condition => {
      if (!Array.isArray(condition)) return Object.entries(condition).every(([name, value]) => name === 'bucket' || form.get(name) === value)
      const [operator, field, value] = condition
      if (operator === 'content-length-range') return file.length >= field && file.length <= value
      return operator === 'eq' && form.get(field.slice(1)) === value
    })
    if (!allowed) return [403]
    put(`${path.replace(/\/$/, '')}/${form.get('key')}`, file, form.get('Content-Type'))
    return [204]
  }

  function handle (req, url, body) {
    const path = url.pathname
    if (req.method === 'POST') return formPost(path, req, body)
    if (!req.headers.authorization && !url.searchParams.get('X-Amz-Signature')) return [403]

    if (req.method === 'PUT' && !req.headers['x-amz-copy-source']) {
      put(path, body, req.headers['content-type'])
      return [200, { etag: objects.get(path).etag }]
    }
    if (req.method === 'PUT') {
      const source = objects.get(`/${req.headers['x-amz-copy-source']}`)
      if (!source) return [404]
      if (source.etag !== req.headers['x-amz-copy-source-if-match']) return [412]
      put(path, source.body, req.headers['content-type'])
      return [200, { 'content-type': 'application/xml' }, `<CopyObjectResult><ETag>${source.etag}</ETag></CopyObjectResult>`]
    }
    if (req.method === 'DELETE') {
      objects.delete(path)
      return [204]
    }

    // Every bucket exists
    if (req.method === 'HEAD' && /^\/[^/]+\/?$/.test(path)) return [200]

    const object = objects.get(path)
    if (!object) return [404]
    if (req.headers['if-match'] && req.headers['if-match'] !== object.etag) return [412]
    const disposition = url.searchParams.get('response-content-disposition')
    const headers = { etag: object.etag, 'content-type': object.type, ...(disposition && { 'content-disposition': disposition }) }
    if (req.method === 'HEAD') return [200, { ...headers, 'content-length': object.body.length }]
    const range = /^bytes=0-(\d+)$/.exec(req.headers.range || '')
    return range ? [206, headers, object.body.subarray(0, Number(range[1]) + 1)] : [200, headers, object.body]
  }

  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    try {
      const [status, headers = {}, body] = await handle(req, new URL(req.url, 'http://localhost'), Buffer.concat(chunks))
      res.writeHead(status, headers).end(body)
    } catch (error) {
      res.writeHead(500).end(error.message)
    }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    endpoint: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
  }
}

module.exports = { startFakeS3 }
