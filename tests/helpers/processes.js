const { spawn } = require('child_process')
const path = require('path')

const ROOT = path.join(__dirname, '..', '..')

/**
 * Start a script of this project and, when readyText is given, wait until it is printed.
 */
function startProcess (script, env = {}, readyText = null) {
  const child = spawn('node', [path.join(ROOT, script)], {
    env: { ...process.env, NODE_PATH: ROOT, ...env },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  child.stderr.resume()
  if (!readyText) {
    child.stdout.resume()
    return Promise.resolve(child)
  }

  return new Promise((resolve, reject) => {
    let output = ''
    let ready = false
    child.once('exit', code => { if (!ready) reject(new Error(`${script} exited with code ${code}\n${output}`)) })
    // Keep reading after startup, otherwise a full pipe would block the child
    child.stdout.on('data', chunk => {
      if (ready) return
      output += chunk
      if (output.includes(readyText)) {
        ready = true
        resolve(child)
      }
    })
  })
}

function stopProcess (child) {
  if (!child || child.exitCode !== null) return Promise.resolve()
  return new Promise(resolve => {
    child.once('exit', resolve)
    child.kill('SIGTERM')
  })
}

module.exports = { startProcess, stopProcess }
