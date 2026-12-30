const fs = require('fs')
const path = require('path')

const DEFAULT_LANGUAGE = 'en'

/**
 * Load an email template, falling back to English when there is no translation.
 * @returns {string} template HTML
 */
module.exports = (name, lang = DEFAULT_LANGUAGE) => {
  const fileFor = language => path.join(__dirname, 'templates', `${name}-${language}.email`)
  const file = fs.existsSync(fileFor(lang)) ? fileFor(lang) : fileFor(DEFAULT_LANGUAGE)
  return fs.readFileSync(file, 'utf8')
}
