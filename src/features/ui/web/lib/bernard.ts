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

export const REGISTRATIONS: Record<string, RegistrationRecord> = {
  'claude-code': { agentId: 'claude-code', provider: 'claude', mode: 'cli-subscription', planConfirmed: true, registeredAt: '2026-11-28T09:40:00Z' },
  codex: { agentId: 'codex', provider: 'codex', mode: 'cli-free', planConfirmed: false, registeredAt: '2026-11-28T09:42:00Z' },
  gemini: { agentId: 'gemini', provider: 'custom-api', mode: 'api-key', planConfirmed: true, registeredAt: '2026-11-28T09:45:00Z' },
  'local-model': { agentId: 'local-model', provider: 'local-model', mode: 'local-model', planConfirmed: true, registeredAt: '2026-11-28T09:47:00Z' },
}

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

export const formatUsd = (n: number) => (n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`)
