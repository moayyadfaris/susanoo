// Loaded with --require: sends Twilio requests to FAKE_TWILIO_URL instead of api.twilio.com
const RequestClient = require('twilio/lib/base/RequestClient')
const Client = RequestClient.default || RequestClient
const request = Client.prototype.request

Client.prototype.request = function (options) {
  return request.call(this, { ...options, uri: options.uri.replace(/^https:\/\/[^/]+/, process.env.FAKE_TWILIO_URL) })
}
