import { readFile, lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

export async function callQuorum(action, args, { directory = process.env.QUORUM_VOICE_PROFILE_DIR ?? path.join(homedir(), 'Library/Application Support/Quorum'), launch = process.env.QUORUM_VOICE_NO_LAUNCH !== '1' } = {}) {
  const descriptor = path.join(directory, 'voiceos/connection.json')
  let connection
  const deadline = Date.now() + (launch ? 20000 : 0)
  let opened = false
  while (true) {
    try {
      const info = await lstat(descriptor)
      if (!info.isFile() || (info.mode & 0o077) || (process.getuid && info.uid !== process.getuid())) throw new Error('Private connection required')
      connection = JSON.parse(await readFile(descriptor, 'utf8'))
      if (connection.version !== 1 || connection.socketPath !== path.join(directory, 'voiceos/bridge.sock') || !/^[0-9a-f]{64}$/.test(connection.token)) throw new Error('Invalid connection')
      return await sendCommand(connection, action, args)
    } catch (error) {
      if (error?.sent) throw error
      if (!launch || Date.now() >= deadline) throw new Error('Open the latest Quorum app, then try again.')
      if (!opened) { const child = spawn('/usr/bin/open', ['-a', 'Quorum'], { stdio: 'ignore' }); child.on('error', () => {}); child.unref(); opened = true }
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
}

function sendCommand(connection, action, args) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(connection.socketPath)
    socket.setEncoding('utf8')
    let input = '', sent = false
    const fail = (message) => reject(Object.assign(new Error(message), { sent }))
    socket.setTimeout(25000, () => { socket.destroy(); fail('Outcome unknown. Check Quorum before sending the task again.') })
    socket.on('connect', () => { sent = true; socket.write(JSON.stringify({ token: connection.token, id: randomUUID(), action, args }) + '\n') })
    socket.on('error', () => fail(sent ? 'Outcome unknown. Check Quorum before sending the task again.' : 'Quorum is not connected. Reopen Quorum, then try again.'))
    socket.on('data', (chunk) => {
      input += chunk
      if (input.length > 65536) { socket.destroy(); fail('Quorum returned too much data.'); return }
      if (!input.includes('\n')) return
      socket.end()
      try { const reply = JSON.parse(input.slice(0, input.indexOf('\n'))); reply.error ? fail(reply.error) : resolve(reply.result) } catch { fail('Quorum returned an invalid response.') }
    })
    socket.on('end', () => { if (!input.includes('\n')) fail('Outcome unknown. Check Quorum before sending the task again.') })
  })
}
