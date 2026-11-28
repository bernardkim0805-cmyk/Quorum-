// Mirrors of Bernard's work, so the UI speaks the same language before it merges into main.
//
// - Agent registration: origin/bernard/claude, src/features/agents/registration.ts
//   (AgentProvider, AccessMode, RegistrationRecord, the COST strings, requiresConsent).
// - Quality learner: origin/bernard/codex, services/learning (quality[model][stepType] on 1–5,
//   Sharvesh's six step types, EMA calibration with sample counts).
// - Routing presets and quality bar: origin/bernard/codex, docs/reference/routing-engine-sharvesh.md.
//
// Shapes are copied, not imported: the feature rules forbid importing another feature's
// implementation, and his branches are not on main yet. Replace with imports once they land.
// All values below are sample data for the demo.
import type { Preference } from '../../../../types'

// ---------- bernard/claude: agent registration ----------

export type AgentProvider = 'claude' | 'codex' | 'local-model' | 'custom-api'
export type AccessMode = 'cli-subscription' | 'cli-free' | 'api-key' | 'local-model'

export interface RegistrationRecord {
  agentId: string
  provider: AgentProvider
  mode: AccessMode
  planConfirmed: boolean
  registeredAt: string
}

/** Verbatim from registration.ts so the UI and the registration flow describe cost the same way. */
export const COST: Record<AccessMode, string> = {
  'cli-subscription': 'Included in your subscription, within its usage limits.',
  'cli-free': "Free, within the provider's free-tier limits.",
  'api-key': 'Billed per token to your API key.',
  'local-model': 'Free. Runs on this computer.',
}

/** Short form for marble labels. */
export const ACCESS_SHORT: Record<AccessMode, string> = {
  'cli-subscription': 'subscription',
  'cli-free': 'free tier',
  'api-key': 'API key',
  'local-model': 'on this computer',
}

/** How the agent is reached, for the panel. */
export const ACCESS_LONG: Record<AccessMode, string> = {
  'cli-subscription': 'Signed-in CLI, paid subscription',
  'cli-free': 'Signed-in CLI, free plan',
  'api-key': 'Your API key',
  'local-model': 'Local model server',
}

/** Paid modes are never chosen silently (registration.ts: requiresConsent). */
export const requiresConsent = (mode: AccessMode) => mode === 'api-key'

/**
 * A registered agent as the UI shows it: Bernard's RegistrationRecord plus the model behind it.
 * The display name always comes from the model, never from a role, so whatever is registered
 * (a CLI agent, a local model, any API) shows up under its own name.
 */
export interface RegisteredAgent extends RegistrationRecord {
  /** The model's own name, e.g. "llama3.2" for a local model or "Gemini" for a custom API. */
  model?: string
}

/** Provider labels from registration.ts DEFAULT_PROFILES; custom APIs and local models use their model name. */
const PROVIDER_LABEL: Record<AgentProvider, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  'local-model': 'Local model',
  'custom-api': 'Custom API',
}

export function displayName(a: RegisteredAgent): string {
  if (a.model) return a.model
  return PROVIDER_LABEL[a.provider]
}

/**
 * Sample registrations, in the shape bernard/claude saves to .local/agents.json. The local model's
 * default matches main's integration host (Ollama, llama3.2). Swap in the real store when it merges.
 */
export const REGISTERED: RegisteredAgent[] = process.env.NEXT_PUBLIC_QUORUM_DESKTOP === '1' ? [] : [
  { agentId: 'claude-code', provider: 'claude', mode: 'cli-subscription', planConfirmed: true, registeredAt: '2026-11-28T09:40:00Z' },
  { agentId: 'codex', provider: 'codex', mode: 'cli-free', planConfirmed: false, registeredAt: '2026-11-28T09:42:00Z' },
  { agentId: 'gemini', provider: 'custom-api', mode: 'api-key', planConfirmed: true, registeredAt: '2026-11-28T09:45:00Z', model: 'Gemini' },
  { agentId: 'local-model', provider: 'local-model', mode: 'local-model', planConfirmed: true, registeredAt: '2026-11-28T09:47:00Z', model: 'llama3.2' },
  { agentId: 'gpt', provider: 'custom-api', mode: 'api-key', planConfirmed: true, registeredAt: '2026-11-28T10:02:00Z', model: 'GPT' },
  { agentId: 'qwen-coder', provider: 'local-model', mode: 'local-model', planConfirmed: true, registeredAt: '2026-11-28T10:05:00Z', model: 'Qwen2.5 Coder' },
]

export const REGISTRATIONS: Record<string, RegisteredAgent> = Object.fromEntries(REGISTERED.map((a) => [a.agentId, a]))

// ---------- bernard/codex: routing step types and the quality learner ----------

export type StepType = 'summarize' | 'research' | 'write' | 'code' | 'plan' | 'check'
export const STEP_TYPES: StepType[] = ['plan', 'code', 'research', 'write', 'summarize', 'check']

/** Per-step routing facts the shared WorkItem contract does not carry yet (Sharvesh's onStepDone fields). */
export interface StepMeta {
  stepType: StepType
  difficulty: 1 | 2 | 3
  wave: number
  estCostUsd: number
}

/** Learned quality for one model and step type: the EMA score and how many observations back it. */
export interface QualityCell {
  score: number
  samples: number
}

/** Sample snapshot in the shape of the learner's `snapshot` command, keyed by agent. */
export const QUALITY: Record<string, Partial<Record<StepType, QualityCell>>> = {
  'claude-code': { plan: { score: 4.6, samples: 31 }, code: { score: 4.4, samples: 48 }, write: { score: 4.5, samples: 22 }, check: { score: 4.7, samples: 19 } },
  codex: { code: { score: 4.3, samples: 37 }, plan: { score: 3.8, samples: 12 }, check: { score: 3.9, samples: 9 } },
  gemini: { code: { score: 4.0, samples: 26 }, research: { score: 4.4, samples: 18 }, summarize: { score: 4.2, samples: 14 } },
  'local-model': { check: { score: 3.6, samples: 11 }, summarize: { score: 3.4, samples: 8 }, write: { score: 3.1, samples: 6 } },
  gpt: { code: { score: 4.3, samples: 21 }, write: { score: 4.4, samples: 16 }, plan: { score: 4.1, samples: 9 } },
  'qwen-coder': { code: { score: 3.7, samples: 7 }, check: { score: 3.3, samples: 4 } },
}

export type RoutingPreset = 'Best' | 'Balanced' | 'Cheap'

/** Sharvesh's presets: quality / monetary cost / speed weights. */
export const PRESETS: Record<RoutingPreset, { quality: number; cost: number; speed: number }> = {
  Cheap: { quality: 0.2, cost: 0.7, speed: 0.1 },
  Balanced: { quality: 0.4, cost: 0.4, speed: 0.2 },
  Best: { quality: 0.8, cost: 0.1, speed: 0.1 },
}

/** The shared contract's preference, read as one of the router's presets. */
export function presetFor(p: Preference): RoutingPreset {
  return p === 'quality' ? 'Best' : p === 'balanced' ? 'Balanced' : 'Cheap'
}

/**
 * The router's quality bar for a step (1–5): base 3 for summarize/plan, 4 otherwise;
 * plus (difficulty − 2); plus 1 when the quality weight is above 0.6.
 */
export function qualityBar(stepType: StepType, difficulty: number, preset: RoutingPreset): number {
  const base = stepType === 'summarize' || stepType === 'plan' ? 3 : 4
  const bar = base + (difficulty - 2) + (PRESETS[preset].quality > 0.6 ? 1 : 0)
  return Math.max(1, Math.min(5, bar))
}

export const formatUsd = (n: number) => (n === 0 ? '$0' : n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`)

// ---------- connecting an AI (bernard/claude registration flow, simplified for the demo) ----------

/**
 * Agents that are registered but can't be reached right now, with a short, safe reason.
 * Mirrors registration.ts RuntimeProblem: the agent is paused, never switched silently.
 */
export const CONNECTION_PROBLEMS = new Map<string, string>([
  ['gemini', 'Gemini rejected the API key. Connect it again with a new key.'],
])

export interface ConnectOption {
  key: string
  label: string
  provider: AgentProvider
  /** Fixed model name for API providers; local models ask for one. */
  model?: string
  modes: AccessMode[]
}

/** What the Connect an AI panel offers. Order: the brains first, then free local. */
export const CONNECT_OPTIONS: ConnectOption[] = [
  { key: 'claude', label: 'Claude', provider: 'claude', modes: ['cli-subscription', 'api-key'] },
  { key: 'codex', label: 'Codex', provider: 'codex', modes: ['cli-free', 'cli-subscription', 'api-key'] },
  { key: 'gemini', label: 'Gemini', provider: 'custom-api', model: 'Gemini', modes: ['api-key'] },
  { key: 'gpt', label: 'GPT', provider: 'custom-api', model: 'GPT', modes: ['api-key'] },
  { key: 'local', label: 'Local model', provider: 'local-model', modes: ['local-model'] },
]

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/**
 * Registers (or re-registers) an agent and clears any connection problem.
 * The real flow hands the key to bernard/claude's registration, which keeps it in .env.local;
 * this demo never stores the key, it only records the non-secret settings.
 */
/** API-key agents that got a key in this session (the key itself is never kept). */
export const KEYS_ADDED = new Set<string>()

// The sample registry, so turning detection off can put the demo back the way it started.
const SAMPLE_REGISTERED = REGISTERED.map((a) => ({ ...a }))
const SAMPLE_PROBLEMS = new Map(CONNECTION_PROBLEMS)

export function restoreSampleAgents() {
  REGISTERED.splice(0, REGISTERED.length, ...SAMPLE_REGISTERED.map((a) => ({ ...a })))
  for (const k of Object.keys(REGISTRATIONS)) delete REGISTRATIONS[k]
  for (const a of REGISTERED) REGISTRATIONS[a.agentId] = a
  CONNECTION_PROBLEMS.clear()
  for (const [k, v] of SAMPLE_PROBLEMS) CONNECTION_PROBLEMS.set(k, v)
}

export function connectAgent(option: ConnectOption, mode: AccessMode, localModel?: string): RegisteredAgent {
  const model = option.provider === 'local-model' ? localModel?.trim() || 'llama3.2' : option.model
  const existing = REGISTERED.find((a) =>
    a.provider === option.provider && (option.provider === 'claude' || option.provider === 'codex' ? true : a.model === model),
  )
  const agentId = existing?.agentId ?? (option.provider === 'local-model' ? `local-${slug(model!)}` : option.key)
  const record: RegisteredAgent = {
    agentId,
    provider: option.provider,
    mode,
    planConfirmed: mode !== 'cli-free',
    registeredAt: new Date().toISOString(),
    ...(model ? { model } : {}),
  }
  const at = REGISTERED.findIndex((a) => a.agentId === agentId)
  if (at >= 0) REGISTERED[at] = record
  else REGISTERED.push(record)
  REGISTRATIONS[agentId] = record
  CONNECTION_PROBLEMS.delete(agentId)
  if (mode === 'api-key') KEYS_ADDED.add(agentId)
  return record
}

/** The exact weights behind a preset, as main's README asks the UI to show them. */
export function weightsLabel(preset: RoutingPreset): string {
  const w = PRESETS[preset]
  return `quality ${w.quality} · cost ${w.cost} · speed ${w.speed}`
}

/**
 * The two-weight form main's shared types carry (OrchestrationTradeoff): quality vs token
 * efficiency, from the preset's quality and cost weights. Speed gets zero weight in this form.
 */
export function tradeoffFor(preset: RoutingPreset): { qualityPercent: number; tokenEfficiencyPercent: number } {
  const w = PRESETS[preset]
  const qualityPercent = Math.round((w.quality / (w.quality + w.cost)) * 100)
  return { qualityPercent, tokenEfficiencyPercent: 100 - qualityPercent }
}
