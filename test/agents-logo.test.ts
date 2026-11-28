import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LOGO_MAX_BYTES, LogoError, LogoStore, detectLogoType } from '../src/features/agents/logo.ts'
import { AgentStore } from '../src/features/agents/agent-store.ts'
import { buildAgentDirectory, initialsFor, updateAgentIdentity } from '../src/features/agents/agent-directory.ts'
import { DEFAULT_PROFILES, registerAgent, selectAccessMode, type RegistrationIO } from '../src/features/agents/registration.ts'

// A real 1×1 PNG.
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))
const SVG = new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#4285f4"/></svg>')
const bytes = (s: string) => new TextEncoder().encode(s)

async function tempDir(t: { after: (fn: () => Promise<void>) => void }) {
  const dir = await mkdtemp(join(tmpdir(), 'quorum-logo-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('image types are detected from content, not names', () => {
  assert.equal(detectLogoType(PNG), 'image/png')
  assert.equal(detectLogoType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'image/jpeg')
  assert.equal(detectLogoType(Uint8Array.from([...bytes('RIFF'), 0, 0, 0, 0, ...bytes('WEBPVP8 ')])), 'image/webp')
  assert.equal(detectLogoType(SVG), 'image/svg+xml')
  assert.throws(() => detectLogoType(bytes('GIF89a....')), (e: LogoError) => e.code === 'unsupported_type')
  assert.throws(() => detectLogoType(new Uint8Array()), (e: LogoError) => e.code === 'empty')
  assert.throws(() => detectLogoType(new Uint8Array(LOGO_MAX_BYTES + 1).fill(0x89)), (e: LogoError) => e.code === 'too_large')
})

test('SVGs with scripts, handlers, or external content are rejected', () => {
  for (const evil of [
    '<svg><script>alert(1)</script></svg>',
    '<svg onload="alert(1)"></svg>',
    '<svg><a href="javascript:alert(1)"><text>x</text></a></svg>',
    '<svg><image href="https://tracker.example/x.png"/></svg>',
    '<svg><image xlink:href="file:///etc/passwd"/></svg>',
    '<svg><foreignObject><div/></foreignObject></svg>',
    '<svg><style>@import url(https://x.example/a.css)</style></svg>',
    '<!DOCTYPE svg [<!ENTITY x "y">]><svg>&x;</svg>',
  ]) {
    assert.throws(() => detectLogoType(bytes(evil)), (e: LogoError) => e.code === 'unsafe_svg', evil)
  }
  assert.equal(detectLogoType(bytes('<svg><use href="#shape"/><rect fill="url(#grad)"/></svg>')), 'image/svg+xml')
})

test('the store is content-addressed, private, and detects tampering', async (t) => {
  const dir = await tempDir(t)
  const store = new LogoStore(join(dir, 'logos'))
  const ref = await store.save(PNG)
  assert.deepEqual(await store.save(PNG), ref, 'same image, same reference')
  assert.equal((await readdir(join(dir, 'logos'))).length, 1)
  const file = join(dir, 'logos', `${ref.sha256}.png`)
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  assert.match(await store.dataUrl(ref), /^data:image\/png;base64,iVBOR/)
  await writeFile(file, 'tampered')
  await assert.rejects(store.load(ref), (e: LogoError) => e.code === 'not_found')
})

function io(identity: Awaited<ReturnType<NonNullable<RegistrationIO['describeAgent']>>>, saved: unknown[]): RegistrationIO {
  return {
    askPlan: async () => 'paid-subscription',
    approveTestRequest: async () => false,
    runTestRequest: async () => false,
    confirm: async (_p, s) => ({ mode: s.mode, consentGiven: false }),
    describeAgent: async () => identity,
    save: async (r) => void saved.push(r),
  }
}
const probes = {
  commandExists: async () => true,
  cliSignedIn: async () => true,
  hasSecret: () => false,
  localModelReachable: async () => false,
}

test('registration saves the user name and logo', async (t) => {
  const logos = new LogoStore(join(await tempDir(t), 'logos'))
  const saved: any[] = []
  const result = await registerAgent(
    { agentId: 'gem', profile: DEFAULT_PROFILES.gemini, logos },
    probes,
    io({ displayName: '  My Gemini  ', logo: PNG }, saved),
    new AbortController().signal,
  )
  assert.equal(result.status, 'registered')
  assert.equal(saved[0].displayName, 'My Gemini')
  assert.equal(saved[0].logo.mimeType, 'image/png')
  assert.equal(saved[0].provider, 'gemini')
})

test('a rejected logo still registers the agent and explains why', async (t) => {
  const logos = new LogoStore(join(await tempDir(t), 'logos'))
  const saved: any[] = []
  const result = await registerAgent(
    { agentId: 'c', profile: DEFAULT_PROFILES.claude, logos },
    probes,
    io({ logo: bytes('<svg onload="x()"></svg>') }, saved),
    new AbortController().signal,
  )
  assert.equal(result.status, 'registered')
  if (result.status === 'registered') assert.equal(result.logoError?.code, 'unsafe_svg')
  assert.equal(saved[0].logo, undefined)
})

test('the directory gives the UI names, logos, and skips logos it already cached', async (t) => {
  const dir = await tempDir(t)
  const logos = new LogoStore(join(dir, 'logos'))
  const store = new AgentStore(join(dir, 'agents.json'))
  const ref = await logos.save(SVG)
  await store.save({ agentId: 'g', provider: 'gemini', mode: 'cli-free', planConfirmed: false, registeredAt: 'x', logo: ref })
  await store.save({ agentId: 'l', provider: 'local-model', mode: 'local-model', planConfirmed: true, registeredAt: 'x', displayName: 'Llama' })

  const first = await buildAgentDirectory(store, logos)
  assert.deepEqual(first.map((e) => [e.agentId, e.displayName]), [['g', 'Gemini'], ['l', 'Llama']])
  assert.match(first[0].logo!.dataUrl, /^data:image\/svg\+xml;base64,/)
  assert.equal(first[1].logo, undefined)

  const cached = await buildAgentDirectory(store, logos, new Set([ref.sha256]))
  assert.deepEqual(cached[0].logo, { sha256: ref.sha256, mimeType: 'image/svg+xml', dataUrl: '' })
  assert.equal(initialsFor('Gemini'), 'G')
  assert.equal(initialsFor('My Claude'), 'MC')
})

test('name and logo can be changed or removed later', async (t) => {
  const dir = await tempDir(t)
  const logos = new LogoStore(join(dir, 'logos'))
  const store = new AgentStore(join(dir, 'agents.json'))
  await store.save({ agentId: 'a', provider: 'claude', mode: 'cli-subscription', planConfirmed: true, registeredAt: 'x' })
  const withLogo = await updateAgentIdentity(store, logos, 'a', { displayName: 'Claude', logo: PNG })
  assert.equal(withLogo.logo?.mimeType, 'image/png')
  const cleared = await updateAgentIdentity(store, logos, 'a', { logo: null, displayName: null })
  assert.equal(cleared.logo, undefined)
  assert.equal(cleared.displayName, undefined)
  await assert.rejects(updateAgentIdentity(store, logos, 'missing', {}), /No registered agent/)
})

test('the store rejects records with an invalid logo reference', async (t) => {
  const store = new AgentStore(join(await tempDir(t), 'agents.json'))
  await assert.rejects(
    store.save({ agentId: 'a', provider: 'claude', mode: 'cli-free', planConfirmed: true, registeredAt: 'x', logo: { sha256: '../../etc', mimeType: 'image/png', byteCount: 1 } }),
  )
})

test('Gemini registers like the other CLIs: its plan is asked', () => {
  const detection = { cliInstalled: true, cliSignedIn: true, apiKeyConfigured: false, localModelReachable: null }
  assert.equal(selectAccessMode(DEFAULT_PROFILES.gemini, detection).kind, 'ask-plan')
  assert.deepEqual(selectAccessMode(DEFAULT_PROFILES.gemini, detection, 'free'), { kind: 'needs-test', mode: 'cli-free' })
})
