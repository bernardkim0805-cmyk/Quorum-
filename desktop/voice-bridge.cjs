const net = require('node:net')
const { randomBytes, timingSafeEqual } = require('node:crypto')
const { mkdir, writeFile, chmod, rm } = require('node:fs/promises')
const path = require('node:path')

const ACTIONS = new Set(['quorum_open_project', 'quorum_submit_task', 'quorum_list_projects', 'quorum_task_status', 'quorum_cancel_task'])

function validCommand(value) {
  if (!value || !ACTIONS.has(value.action) || typeof value.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(value.id)) throw new Error('Invalid Quorum command.')
  const args = value.args ?? {}
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Invalid Quorum arguments.')
  for (const [key, limit] of [['project_name', 120], ['task_id', 80], ['instruction', 12000], ['selected_text', 4000]]) {
    if (args[key] !== undefined && (typeof args[key] !== 'string' || args[key].length > limit)) throw new Error('Invalid ' + key + '.')
  }
  if (value.action === 'quorum_submit_task' && !args.instruction?.trim()) throw new Error('Say what you want Quorum to do.')
  if (args.create !== undefined && typeof args.create !== 'boolean') throw new Error('Invalid create option.')
  if (args.quality_percent !== undefined && (!Number.isFinite(args.quality_percent) || args.quality_percent < 0 || args.quality_percent > 100)) throw new Error('Quality must be from 0 to 100.')
  const clean = Object.fromEntries(['project_name', 'task_id', 'instruction', 'selected_text', 'create', 'quality_percent'].filter((key) => args[key] !== undefined).map((key) => [key, args[key]]))
  return { id: value.id, action: value.action, args: clean }
}

async function startVoiceBridge({ directory, dispatch }) {
  const folder = path.join(directory, 'voiceos')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  await chmod(folder, 0o700)
  const socketPath = path.join(folder, 'bridge.sock')
  const descriptor = path.join(folder, 'connection.json')
  await rm(socketPath, { force: true })
  const token = randomBytes(32).toString('hex')
  const seen = new Map()
  const sockets = new Set()
  const server = net.createServer((socket) => {
    socket.setEncoding('utf8')
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    socket.on('error', () => {})
    socket.setTimeout(25000, () => socket.destroy())
    let input = '', bytes = 0, received = false
    const reply = (value) => { if (!socket.destroyed) socket.end(JSON.stringify(value) + '\n') }
    socket.on('data', (chunk) => {
      if (received) return
      bytes += Buffer.byteLength(chunk)
      if (bytes > 65536) { received = true; reply({ error: 'Quorum command is too large.' }); return }
      input += chunk
      if (!input.includes('\n')) return
      received = true
      void (async () => {
        try {
          const raw = JSON.parse(input.slice(0, input.indexOf('\n')))
          if (typeof raw.token !== 'string' || Buffer.byteLength(raw.token) !== Buffer.byteLength(token) || !timingSafeEqual(Buffer.from(raw.token), Buffer.from(token))) throw new Error('Quorum connection is not authorized.')
          const command = validCommand(raw)
          const fingerprint = JSON.stringify(command)
          let entry = seen.get(command.id)
          if (entry && entry.fingerprint !== fingerprint) throw new Error('Command ID was already used.')
          if (!entry) {
            if (seen.size >= 1000) throw new Error('Too many voice commands. Reopen Quorum.')
            const promise = Promise.resolve().then(() => dispatch(command)).then((result) => ({ result }), (error) => ({ error: error instanceof Error ? error.message : 'Quorum command failed.' }))
            entry = { fingerprint, promise }
            seen.set(command.id, entry)
          }
          reply(await entry.promise)
        } catch (error) { reply({ error: error instanceof Error ? error.message : 'Quorum command failed.' }) }
      })()
    })
  })
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socketPath, resolve) })
  await chmod(socketPath, 0o600)
  await writeFile(descriptor, JSON.stringify({ version: 1, socketPath, token }), { mode: 0o600 })
  return {
    async close() {
      for (const socket of sockets) socket.destroy()
      await new Promise((resolve) => server.close(resolve))
      await rm(descriptor, { force: true })
      await rm(socketPath, { force: true })
    },
  }
}

module.exports = { startVoiceBridge, validCommand }
