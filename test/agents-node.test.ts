// Integration tests against fake CLIs, a local HTTP server, and temp files.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, chmod, readFile, stat, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { childEnv, createNodeProbes, loopbackUrl } from '../src/features/agents/node-probes.ts'
import { AgentStore, AgentStoreError } from '../src/features/agents/agent-store.ts'
import { DEFAULT_PROFILES, type RegistrationRecord } from '../src/features/agents/registration.ts'

const signal = () => new AbortController().signal

/** Creates a fake `name` executable that exits with `code` and records whether it saw a key. */
async function fakeCli(dir: string, name: string, code: number) {
  const path = join(dir, name)
  await writeFile(path, `#!/bin/sh\n[ -n "$ANTHROPIC_API_KEY$OPENAI_API_KEY" ] && echo leaked > "${dir}/leak"\nexit ${code}\n`)
  await chmod(path, 0o755)
}

test('signed-in, signed-out, and unexpected exit codes map to true, false, unknown', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'quorum-cli-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const env = { PATH: dir, HOME: dir, ANTHROPIC_API_KEY: 'canary', OPENAI_API_KEY: 'canary' }
  const probes = createNodeProbes({ env })

  await fakeCli(dir, 'claude', 0)
  assert.equal(await probes.commandExists('claude'), true)
  assert.equal(await probes.cliSignedIn(DEFAULT_PROFILES.claude, signal()), true)

  await fakeCli(dir, 'claude', 1)
  assert.equal(await probes.cliSignedIn(DEFAULT_PROFILES.claude, signal()), false)

  await fakeCli(dir, 'claude', 7)
  assert.equal(await probes.cliSignedIn(DEFAULT_PROFILES.claude, signal()), null)

  await assert.rejects(readFile(join(dir, 'leak')), 'provider keys must not reach the CLI')
})

test('a missing CLI is not installed and has unknown sign-in', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'quorum-cli-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const probes = createNodeProbes({ env: { PATH: dir } })
  assert.equal(await probes.commandExists('codex'), false)
  assert.equal(await probes.cliSignedIn(DEFAULT_PROFILES.codex, signal()), null)
  assert.equal(await probes.commandExists('/bin/sh'), false, 'paths are not looked up')
})

test('a hanging status command times out as unknown', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'quorum-cli-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'codex'), '#!/bin/sh\nsleep 5\n')
  await chmod(join(dir, 'codex'), 0o755)
  const probes = createNodeProbes({ env: { PATH: dir }, timeoutMs: 200 })
  assert.equal(await probes.cliSignedIn(DEFAULT_PROFILES.codex, signal()), null)
})

test('child environment keeps only allowlisted variables', () => {
  assert.deepEqual(childEnv({ PATH: '/bin', HOME: '/h', OPENAI_API_KEY: 'x', QUORUM_OPENAI_API_KEY: 'y' }), { PATH: '/bin', HOME: '/h' })
})

test('secrets count only when non-blank', () => {
  const probes = createNodeProbes({ env: { A: 'key', B: '   ' } })
  assert.equal(probes.hasSecret('A'), true)
  assert.equal(probes.hasSecret('B'), false)
  assert.equal(probes.hasSecret('C'), false)
})

test('local model is reachable only on loopback with a version response', async (t) => {
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(req.url === '/api/version' ? JSON.stringify({ version: '0.0.0-test' }) : '{}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const port = (server.address() as { port: number }).port

  assert.equal(await createNodeProbes({ env: {}, localModelUrl: `http://127.0.0.1:${port}` }).localModelReachable(signal()), true)
  assert.equal(await createNodeProbes({ env: {}, localModelUrl: 'http://127.0.0.1:1' }).localModelReachable(signal()), false)
  assert.equal(await createNodeProbes({ env: {} }).localModelReachable(signal()), false)
  assert.equal(loopbackUrl('http://example.com:11434'), null)
  assert.equal(loopbackUrl('file:///etc/passwd'), null)
})

const record = (agentId: string, mode: RegistrationRecord['mode'] = 'cli-subscription'): RegistrationRecord => ({
  agentId,
  provider: 'claude',
  mode,
  planConfirmed: true,
  registeredAt: '2026-01-01T00:00:00.000Z',
})

test('store saves, replaces by agentId, removes, and writes a private file', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'quorum-store-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'nested', 'agents.json')
  const store = new AgentStore(path)

  assert.deepEqual(await store.list(), [])
  await store.save(record('a'))
  await store.save(record('b'))
  await store.save(record('a', 'api-key'))
  assert.deepEqual((await store.list()).map((r) => `${r.agentId}:${r.mode}`), ['b:cli-subscription', 'a:api-key'])
  assert.equal(await store.remove('b'), true)
  assert.equal(await store.remove('missing'), false)
  assert.equal((await stat(path)).mode & 0o777, 0o600)
})

test('store refuses to overwrite a damaged file', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'quorum-store-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'agents.json')
  await writeFile(path, '{ not json')
  const store = new AgentStore(path)
  await assert.rejects(store.save(record('a')), AgentStoreError)
  assert.equal(await readFile(path, 'utf8'), '{ not json')
})

test('store rejects invalid records', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'quorum-store-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new AgentStore(join(dir, 'agents.json'))
  await assert.rejects(store.save({ ...record('a'), mode: 'magic' as never }), AgentStoreError)
})
