import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { createRequire } from 'node:module'
import { findVoiceProject, makeVoiceRequest } from '../src/features/ui/web/lib/voiceos.ts'
const { startVoiceBridge, validCommand } = createRequire(import.meta.url)('../desktop/voice-bridge.cjs')

test('VoiceOS project lookup uses exact names/IDs and rejects ambiguity', () => {
  const projects = [{ id: 'one', title: 'Study', request: { text: '' } }, { id: 'two', title: 'Writing', request: { text: '' } }] as any
  assert.equal(findVoiceProject(projects, { project_name: 'study' }, 'two')?.id, 'one')
  assert.equal(findVoiceProject(projects, {}, 'two')?.id, 'two')
  assert.equal(findVoiceProject(projects, { task_id: 'missing' }, 'two'), undefined)
  assert.throws(() => findVoiceProject([...projects, { ...projects[0], id: 'three' }], { project_name: 'Study' }, 'two'))
})

test('voice instructions retain provenance, weights, and bounded earlier context', () => {
  const request = makeVoiceRequest({ id: 'voice-test', action: 'quorum_submit_task', args: { instruction: 'Explain entropy.', selected_text: 'A synthetic selection', quality_percent: 10 } }, { id: 'prior', title: 'Study', request: { text: 'Previous '.repeat(5000) } } as any, 'Previous output', { preference: 'balanced', maxParallelAgents: 2 })
  assert.equal(request.source, 'voice')
  assert(request.text.startsWith('Explain entropy.'))
  assert(request.text.includes('agent-supplied selection'))
  assert(request.text.includes('Earlier project context (excerpt'))
  assert(request.text.length <= 20000)
  assert.deepEqual(request.preferences.tradeoff, { qualityPercent: 10, tokenEfficiencyPercent: 90 })
  assert.throws(() => makeVoiceRequest({ id: 'bad', action: 'quorum_submit_task', args: { instruction: 'task', quality_percent: 101 } }, undefined, undefined, { preference: 'balanced', maxParallelAgents: 1 }))
})

test('native bridge rejects arbitrary actions and invalid arguments', () => {
  assert.throws(() => validCommand({ id: 'valid', action: 'execute_shell', args: {} }))
  assert.throws(() => validCommand({ id: 'valid', action: 'quorum_submit_task', args: { instruction: ' ' } }))
  assert.throws(() => validCommand({ id: 'valid', action: 'quorum_open_project', args: { create: 'true' } }))
})

test('private socket authenticates, preserves Unicode, and deduplicates effects', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'q-voice-'))
  let calls = 0
  const bridge = await startVoiceBridge({ directory, dispatch: async (command: any) => { calls++; return { message: command.args.instruction } } })
  try {
    const file = path.join(directory, 'voiceos/connection.json')
    const config = JSON.parse(await readFile(file, 'utf8'))
    assert.equal((await stat(file)).mode & 0o777, 0o600)
    assert.equal((await stat(config.socketPath)).mode & 0o777, 0o600)
    const send = (command: any): Promise<any> => new Promise((resolve, reject) => {
      const socket = net.createConnection(config.socketPath); socket.setEncoding('utf8'); let buffer = ''
      socket.on('error', reject); socket.on('connect', () => socket.write(JSON.stringify(command) + '\n'))
      socket.on('data', (chunk) => { buffer += chunk; if (buffer.includes('\n')) { socket.end(); resolve(JSON.parse(buffer)) } })
    })
    const command = { token: config.token, id: 'same-id', action: 'quorum_submit_task', args: { instruction: 'Explain π and café ☕' } }
    assert((await send({ ...command, token: 'wrong' })).error)
    assert.equal(calls, 0)
    const [a,b] = await Promise.all([send(command), send(command)])
    assert.equal(a.result.message, command.args.instruction); assert.deepEqual(a,b); assert.equal(calls,1)
    assert((await send({ ...command, args: { instruction: 'Different instruction' } })).error)
    assert.equal(calls,1)
  } finally { await bridge.close(); await rm(directory, { recursive: true, force: true }) }
})
