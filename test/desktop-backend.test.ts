import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { connect, listConnections, prepare, executeRun, cancelRun } from '../src/features/ui/web/lib/desktop-server.ts'
import { authorizedDesktopRequest } from '../src/features/ui/web/lib/desktop-auth.ts'

test('desktop API requires its private cookie and same-origin writes', () => {
  process.env.QUORUM_DESKTOP_TOKEN = 'test-session-token'
  const request = (cookie: string, origin = 'http://127.0.0.1:19873') => new Request('http://127.0.0.1:19873/api/desktop', { headers: { cookie, origin } })
  assert.equal(authorizedDesktopRequest(request('')), false)
  assert.equal(authorizedDesktopRequest(request('quorum-desktop=wrong')), false)
  assert.equal(authorizedDesktopRequest(request('quorum-desktop=test-session-token', 'https://other.example')), false)
  assert.equal(authorizedDesktopRequest(request('quorum-desktop=test-session-token')), true)
  assert.doesNotThrow(() => authorizedDesktopRequest(request('quorum-desktop=é'.repeat(20))))
  const previousOrigin = process.env.QUORUM_DESKTOP_ORIGIN
  process.env.QUORUM_DESKTOP_ORIGIN = 'http://127.0.0.1:19873'
  try {
    const normalized = (origin: string) => new Request('http://localhost:19873/api/desktop', { headers: { cookie: 'quorum-desktop=test-session-token', origin } })
    assert.equal(authorizedDesktopRequest(normalized('http://127.0.0.1:19873')), true)
    assert.equal(authorizedDesktopRequest(normalized('http://localhost:19873')), false)
    assert.equal(authorizedDesktopRequest(normalized('http://127.0.0.1:19874')), false)
    assert.equal(authorizedDesktopRequest(normalized('https://other.example')), false)
  } finally {
    if (previousOrigin === undefined) delete process.env.QUORUM_DESKTOP_ORIGIN
    else process.env.QUORUM_DESKTOP_ORIGIN = previousOrigin
  }
  delete process.env.QUORUM_DESKTOP_TOKEN
})

test('desktop real backend plans, waits, executes, and keeps private connection values out of responses', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'quorum-desktop-'))
  const previousFetch = globalThis.fetch
  const previousData = process.env.QUORUM_DESKTOP_DATA_DIR
  process.env.QUORUM_DESKTOP_DATA_DIR = directory
  const calls: string[] = []
  const answer = 'A real adapter fixture response, returned only after explicit execution approval.'
  globalThis.fetch = async (url, init) => {
    const target = String(url)
    assert(target.startsWith('http://127.0.0.1:11434/'), 'test must never contact a provider')
    if (target.endsWith('/api/show')) return Response.json({ capabilities: ['completion'] })
    const input = JSON.parse(String(init?.body))
    const planning = input.messages[0].content.startsWith('You split')
    calls.push(planning ? 'planning' : 'execution')
    return Response.json({ message: { content: planning ? JSON.stringify({ steps: [{ id: 's1', type: 'summarize', description: 'Summarize', difficulty: 1, dependsOn: [], critical: false }] }) : answer }, prompt_eval_count: 20, eval_count: 10 })
  }
  try {
    const secret = 'test-only-placeholder-not-a-provider-key'
    const api = await connect({ key: 'gpt', mode: 'api-key', apiKey: secret, model: 'test-provider-model', consent: true })
    assert(!JSON.stringify(api).includes(secret))
    await connect({ key: 'local', mode: 'local-model', model: 'fixture-local' })
    const publicRecords = await listConnections()
    assert(!JSON.stringify(publicRecords).includes(secret))
    assert.equal((await stat(path.join(directory, 'connections.json'))).mode & 0o777, 0o600)
    assert((await readFile(path.join(directory, 'connections.json'), 'utf8')).includes(secret))
    const prepared = await prepare({ id: 'test-request', text: 'Summarize this fixture', preferences: { preference: 'balanced' } })
    assert.equal(prepared.plan.workItems[0].assignedAgentId, 'local-fixture-local')
    assert.deepEqual(calls, ['planning'])
    const stream = executeRun('test-request')
    const messages = (await new Response(stream).text()).trim().split('\n').map((line) => JSON.parse(line))
    const result = messages.find((m) => m.result)?.result
    assert.equal(result.receipt.engine.answer, answer)
    assert.deepEqual(calls, ['planning', 'execution'])
    assert(!JSON.stringify(messages).includes(secret))
    assert.throws(() => executeRun('test-request'))
    await prepare({ id: 'cancelled-request', text: 'Do not execute', preferences: { preference: 'balanced' } })
    cancelRun('cancelled-request')
    const cancelled = (await new Response(executeRun('cancelled-request')).text()).trim().split('\n').map((line) => JSON.parse(line)).find((m) => m.result)?.result
    assert.equal(cancelled.status, 'cancelled')
    assert.equal(calls.filter((c) => c === 'execution').length, 1)
  } finally {
    globalThis.fetch = previousFetch
    if (previousData === undefined) delete process.env.QUORUM_DESKTOP_DATA_DIR; else process.env.QUORUM_DESKTOP_DATA_DIR = previousData
    await rm(directory, { recursive: true, force: true })
  }
})
