// Run: node --experimental-strip-types --test test/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PROFILES,
  fallbackOptions,
  registerAgent,
  selectAccessMode,
  type AccessDetection,
  type DetectionProbes,
  type RegistrationIO,
  type RegistrationRecord,
} from '../src/features/agents/registration.ts'

const claude = DEFAULT_PROFILES.claude
const codex = DEFAULT_PROFILES.codex
const local = DEFAULT_PROFILES.localModel

const detected = (over: Partial<AccessDetection> = {}): AccessDetection => ({
  cliInstalled: true,
  cliSignedIn: true,
  apiKeyConfigured: false,
  localModelReachable: null,
  ...over,
})

function probes(d: AccessDetection, calls: string[] = []): DetectionProbes {
  return {
    commandExists: async (c) => (calls.push(`exists:${c}`), d.cliInstalled === true),
    cliSignedIn: async () => (calls.push('signedIn'), d.cliSignedIn),
    hasSecret: () => d.apiKeyConfigured,
    localModelReachable: async () => (calls.push('local'), d.localModelReachable === true),
  }
}

function io(answers: Partial<{ plan: any; approveTest: boolean; testOk: boolean; confirm: any }>, log: string[] = []) {
  const saved: RegistrationRecord[] = []
  const impl: RegistrationIO = {
    askPlan: async () => (log.push('askPlan'), answers.plan ?? null),
    approveTestRequest: async () => (log.push('approveTest'), answers.approveTest ?? false),
    runTestRequest: async () => (log.push('runTest'), answers.testOk ?? false),
    confirm: async (_p, s) => (log.push(`confirm:${s.mode}`), answers.confirm === undefined ? { mode: s.mode, consentGiven: false } : answers.confirm),
    save: async (r) => void saved.push(r),
  }
  return { impl, saved, log }
}

const signal = () => new AbortController().signal
const fixedNow = () => new Date('2026-01-01T00:00:00.000Z')

test('a signed-in CLI cannot reveal the plan, so the user is asked', () => {
  assert.equal(selectAccessMode(claude, detected()).kind, 'ask-plan')
})

test('a key with no CLI selects api-key without asking, and requires consent', () => {
  const out = selectAccessMode(claude, detected({ cliInstalled: false, cliSignedIn: false, apiKeyConfigured: true }))
  assert.equal(out.kind, 'selected')
  if (out.kind === 'selected') {
    assert.equal(out.selection.mode, 'api-key')
    assert.equal(out.selection.requiresConsent, true)
  }
})

test('paid + signed in selects cli-subscription', () => {
  const out = selectAccessMode(claude, detected(), 'paid-subscription')
  assert.deepEqual(out.kind === 'selected' && out.selection.mode, 'cli-subscription')
})

test('paid but not signed in explains what to do', () => {
  const out = selectAccessMode(claude, detected({ cliSignedIn: false }), 'paid-subscription')
  assert.equal(out.kind, 'unavailable')
  if (out.kind === 'unavailable') assert.match(out.reason, /Sign in to claude/)
})

test('free Claude has no CLI access and suggests a local model', () => {
  const out = selectAccessMode(claude, detected(), 'free')
  assert.equal(out.kind, 'unavailable')
  if (out.kind === 'unavailable') assert.deepEqual(out.suggestions, ['local-model'])
})

test('free Codex with unknown free-tier CLI needs a consented test', () => {
  assert.deepEqual(selectAccessMode(codex, detected(), 'free'), { kind: 'needs-test', mode: 'cli-free' })
})

test('not sure + signed in tests and assumes free-tier limits', () => {
  assert.deepEqual(selectAccessMode(claude, detected(), 'not-sure'), { kind: 'needs-test', mode: 'cli-free' })
})

test('api-key declared without a key is unavailable', () => {
  const out = selectAccessMode(claude, detected(), 'api-key')
  assert.equal(out.kind, 'unavailable')
  if (out.kind === 'unavailable') assert.match(out.reason, /QUORUM_ANTHROPIC_API_KEY/)
})

test('local model depends only on reachability', () => {
  assert.equal(selectAccessMode(local, detected({ cliInstalled: null, cliSignedIn: null, localModelReachable: true })).kind, 'selected')
  assert.equal(selectAccessMode(local, detected({ cliInstalled: null, cliSignedIn: null, localModelReachable: false })).kind, 'unavailable')
})

test('full flow: paid user is registered on cli-subscription and saved', async () => {
  const { impl, saved, log } = io({ plan: 'paid-subscription' })
  const result = await registerAgent({ agentId: 'claude-1', profile: claude }, probes(detected()), impl, signal(), fixedNow)
  assert.equal(result.status, 'registered')
  assert.deepEqual(saved, [{ agentId: 'claude-1', provider: 'claude', mode: 'cli-subscription', planConfirmed: true, registeredAt: '2026-01-01T00:00:00.000Z' }])
  assert.deepEqual(log, ['askPlan', 'confirm:cli-subscription'])
})

test('full flow: declining the test request sends nothing and saves nothing', async () => {
  const { impl, saved, log } = io({ plan: 'not-sure', approveTest: false })
  const result = await registerAgent({ agentId: 'c', profile: claude }, probes(detected()), impl, signal(), fixedNow)
  assert.equal(result.status, 'cancelled')
  assert.equal(saved.length, 0)
  assert.ok(!log.includes('runTest'))
})

test('full flow: an approved, successful test records an unconfirmed plan', async () => {
  const { impl, saved } = io({ plan: 'not-sure', approveTest: true, testOk: true })
  await registerAgent({ agentId: 'c', profile: codex }, probes(detected()), impl, signal(), fixedNow)
  assert.equal(saved[0]?.mode, 'cli-free')
  assert.equal(saved[0]?.planConfirmed, false)
})

test('full flow: api-key is not saved without consent', async () => {
  const d = detected({ cliInstalled: false, cliSignedIn: false, apiKeyConfigured: true })
  const { impl, saved } = io({})
  const result = await registerAgent({ agentId: 'c', profile: claude }, probes(d), impl, signal(), fixedNow)
  assert.equal(result.status, 'cancelled')
  assert.equal(saved.length, 0)
})

test('full flow: switching at confirmation to an unavailable mode is refused', async () => {
  const { impl, saved } = io({ plan: 'paid-subscription', confirm: { mode: 'api-key', consentGiven: true } })
  const result = await registerAgent({ agentId: 'c', profile: claude }, probes(detected()), impl, signal(), fixedNow)
  assert.equal(result.status, 'unavailable')
  assert.equal(saved.length, 0)
})

test('detection never checks sign-in when the CLI is missing', async () => {
  const calls: string[] = []
  const { impl } = io({ plan: null })
  await registerAgent({ agentId: 'c', profile: claude }, probes(detected({ cliInstalled: false }), calls), impl, signal(), fixedNow)
  assert.deepEqual(calls, ['exists:claude'])
})

test('usage limit pauses and never switches to a paid mode without consent', () => {
  const record: RegistrationRecord = { agentId: 'c', provider: 'claude', mode: 'cli-subscription', planConfirmed: true, registeredAt: '' }
  const options = fallbackOptions(record, 'usage-limit', detected({ apiKeyConfigured: true }))
  assert.deepEqual(options[0], { action: 'wait', requiresConsent: false })
  const paid = options.find((o) => o.mode === 'api-key')
  assert.equal(paid?.requiresConsent, true)
})

test('expired sign-in asks to re-register instead of retrying', () => {
  const record: RegistrationRecord = { agentId: 'c', provider: 'codex', mode: 'cli-free', planConfirmed: false, registeredAt: '' }
  assert.deepEqual(fallbackOptions(record, 'auth-expired', detected()), [{ action: 're-register', requiresConsent: false }])
})

test('a custom API never claims per-token billing, but still needs consent', () => {
  const custom = { provider: 'custom-api' as const, label: 'My API', freeTierCli: 'no' as const }
  const out = selectAccessMode(custom, detected({ cliInstalled: null, cliSignedIn: null }))
  assert.equal(out.kind, 'selected')
  if (out.kind === 'selected') {
    assert.match(out.selection.costSummary, /depends on this API/)
    assert.doesNotMatch(out.selection.costSummary, /per token/)
    assert.equal(out.selection.requiresConsent, true)
  }
})
