import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVisionService, validateInput, LIMITS } from '../src/features/camera/core.mjs'
import { createGestureGate } from '../src/features/camera/gestures.mjs'
// Minimal JPEG header for validator tests only; provider calls are injected.
const jpeg = Buffer.from([255,216,255,192,0,17,8,0,64,0,64,3,1,17,0,2,17,0,3,17,0,255,217])
const input = () => ({ mode: 'workspace', goal: 'Check this project', history: '', frames: [{ timestamp: new Date().toISOString(), data: 'data:image/jpeg;base64,' + jpeg.toString('base64') }] })
function setup(fetchImpl = async () => ({ ok: true, json: async () => ({ status: 'completed', usage: { input_tokens: 100, output_tokens: 50 }, output: [{ content: [{ type: 'output_text', text: 'A visible structure. Check its support.' }] }] }) })) {
  let time = 0
  const ledgerPath = join(mkdtempSync(join(tmpdir(), 'quorum-camera-test-')), 'ledger.json')
  return { service: createVisionService({ key: 'synthetic', ledgerPath, fetchImpl, now: () => time }), advance: n => time += n, ledgerPath }
}
test('consent and Learning mode fail closed before provider access', async () => {
  const { service } = setup(() => assert.fail('No outbound call allowed'))
  assert.throws(() => service.start({ mode: 'workspace', consent: false }), /consent/)
  assert.throws(() => service.start({ mode: 'learning', consent: true }), /learning/)
  assert.throws(() => validateInput({ ...input(), mode: 'learning' }), /learning/)
})
test('only bounded JPEG data accepted; URLs and oversized dimensions rejected', () => {
  assert.throws(() => validateInput({ ...input(), frames: [{ timestamp: new Date().toISOString(), data: 'https://example.com/private' }] }), /frame/)
  const b = Buffer.from(jpeg); b.writeUInt16BE(4096, 9)
  assert.throws(() => validateInput({ ...input(), frames: [{ timestamp: new Date().toISOString(), data: 'data:image/jpeg;base64,' + b.toString('base64') }] }), /dimensions/)
})
test('usage, cadence, session expiration and stop are enforced', async () => {
  const { service, advance } = setup(), { id } = service.start({ mode: 'workspace', consent: true })
  const result = await service.analyze(id, input())
  assert.equal(result.metrics.costUsd, 0.00035)
  await assert.rejects(service.analyze(id, input()), /rate_limit/)
  advance(LIMITS.durationMs)
  await assert.rejects(service.analyze(id, input()), /expired/)
  service.stop(id)
})
test('held gesture emits once; brief tracking loss does not repeat; release rearms', () => {
  const events = [], gate = createGestureGate(e => events.push(e))
  for (let t = 0; t < 2000; t += 80) gate('thumbs_up', .95, t)
  assert.equal(events.length, 1)
  gate('', 0, 2000); gate('thumbs_up', .95, 2080); gate('thumbs_up', .95, 2240)
  assert.equal(events.length, 1)
  gate('', 0, 2400); gate('', 0, 2720); gate('thumbs_up', .95, 2800); gate('thumbs_up', .95, 2960)
  assert.equal(events.length, 2)
})
test('unknown failed attempts retain budget across restart and stop paid calls', async () => {
  let calls = 0
  const s = setup(async () => { calls++; throw Error('secret provider body') })
  const { id } = s.service.start({ consent: true, mode: 'workspace' })
  for (let i = 0; i < 10; i++) { await assert.rejects(s.service.analyze(id, input()), /unavailable/); s.advance(5000) }
  await assert.rejects(s.service.analyze(id, input()), /budget/)
  assert.equal(calls, 10)
  assert.ok(Math.abs(JSON.parse(readFileSync(s.ledgerPath)).reservedOrSpentUsd - .5) < .00001)
  const resumed = createVisionService({ key: 'synthetic', ledgerPath: s.ledgerPath, fetchImpl: async () => { throw Error() } })
  assert.ok(resumed.start({ consent: true, mode: 'workspace' }).id)
})
test('stop aborts in-flight requests and prevents late output', async () => {
  let release
  const s = setup(async () => new Promise(resolve => { release = resolve }))
  const { id } = s.service.start({ consent: true, mode: 'workspace' })
  const pending = s.service.analyze(id, input()); s.service.stop(id)
  release({ ok: true, json: async () => ({ status: 'completed', output: [] }) })
  await assert.rejects(pending, /cancelled/)
})
