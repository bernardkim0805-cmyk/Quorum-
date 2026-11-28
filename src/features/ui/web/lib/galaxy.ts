import type { AgentContract, OrchestrationPlan, UserRequest, WorkItem } from '../../../../types'
import { decisionFor, type Guardrails } from './justin'
import type { HostItemStatus } from './host'
import { ACCESS_SHORT, COST, QUALITY, REGISTERED, REGISTRATIONS, requiresConsent, type AccessMode, type AgentProvider, type QualityCell, type StepType } from './bernard'

export type AgentStatus = 'Done' | 'Working' | 'Queued' | "Can't connect" | 'Hint only' | 'Locked' | 'Failed' | 'Blocked' | 'Cancelled'
export type OrbState = 'queued' | 'working' | 'done' | 'waiting'
export type MarbleTexture = 'flame' | 'wave' | 'stripes' | 'disk' | 'rainbow'

export interface AgentBody {
  id: string
  name: string
  /** How Bernard's registration reaches this agent, and what it costs. */
  access: AccessMode | null
  accessShort: string
  costSummary: string
  planConfirmed: boolean
  needsConsent: boolean
  quality: Partial<Record<StepType, QualityCell>>
  texture: MarbleTexture
  capabilities: string[]
  status: AgentStatus
  orb: OrbState
  items: WorkItem[]
  progress: number // 0–100
  tokens: number
  c1: string // core colour
  c2: string // rim colour
  radius: number
  orbit: number
  speed: number
  phase: number
}

const SPARE_TEXTURES: MarbleTexture[] = ['flame', 'wave', 'stripes', 'disk']
// Starting angles on each orbit, spread so the marbles begin evenly around the centre.
const PHASES = [0.5, 2.4, 3.6, 5.85, 1.4, 4.6]

// Look follows the provider family, so any newly registered model gets one automatically.
// Two agents from the same family get different shades so they stay apart.
const FAMILY: Record<AgentProvider, { colours: Array<[string, string]>; texture: MarbleTexture }> = {
  claude: { colours: [['#CFE8FF', '#3D8BFF'], ['#D9F3FF', '#22B8E0']], texture: 'flame' },
  codex: { colours: [['#EAD9FF', '#9B5CFF'], ['#FFD6E4', '#FF4F8B']], texture: 'wave' },
  'custom-api': { colours: [['#D4FFF1', '#1FC99A'], ['#F2FFCC', '#A8D400'], ['#FFD6E4', '#FF4F8B']], texture: 'stripes' },
  'local-model': { colours: [['#FFE7CC', '#FF8A3D'], ['#FFF1C2', '#E0A800']], texture: 'disk' },
}
const SPARE: Array<[string, string]> = [
  ['#FFD6E4', '#FF4F8B'],
  ['#F2FFCC', '#A8D400'],
  ['#D9F3FF', '#22B8E0'],
]

/** Which shade within its family an agent gets: its position among registered agents of that provider. */
function lookFor(id: string): { colours: [string, string]; texture: MarbleTexture } {
  const reg = REGISTRATIONS[id]
  if (reg) {
    const fam = FAMILY[reg.provider]
    const nth = REGISTERED.filter((a) => a.provider === reg.provider).findIndex((a) => a.agentId === id)
    return { colours: fam.colours[Math.max(0, nth) % fam.colours.length], texture: fam.texture }
  }
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0
  return { colours: SPARE[Math.abs(h) % SPARE.length], texture: SPARE_TEXTURES[Math.abs(h) % SPARE_TEXTURES.length] }
}

export const colourFor = (id: string): [string, string] => lookFor(id).colours

export const PROJECT_ID = 'project'

export function progressOf(items: WorkItem[]): number {
  if (!items.length) return 0
  return Math.round((items.filter((w) => w.status === 'done').length / items.length) * 100)
}

/** Done, or settled by the guardrails without an agent (hint only, blocked): nothing more will run. */
export const isSettled = (w: WorkItem, g: Guardrails) => {
  const d = decisionFor(g, w.id)
  return w.status === 'done' || d === 'guidance-only' || d === 'blocked'
}

function statusOf(agent: AgentContract | undefined, items: WorkItem[], g: Guardrails, host: Record<string, HostItemStatus>): [AgentStatus, OrbState] {
  if (agent?.status === 'offline' && items.some((w) => w.status !== 'done')) return ["Can't connect", 'queued']
  if (items.length && items.every((w) => w.status === 'done')) return ['Done', 'done']
  if (items.some((w) => host[w.id] === 'failed')) return ['Failed', 'queued']
  if (items.some((w) => w.status !== 'done') && items.every((w) => w.status === 'done' || host[w.id] === 'cancelled')) return ['Cancelled', 'queued']
  if (items.some((w) => w.status === 'running')) return ['Working', 'working']
  const open = items.filter((w) => w.status !== 'done')
  if (open.some((w) => decisionFor(g, w.id) === 'locked')) return ['Locked', 'waiting']
  if (open.length && open.every((w) => host[w.id] === 'blocked' || decisionFor(g, w.id) === 'blocked')) return ['Blocked', 'queued']
  if (open.length && open.every((w) => isSettled(w, g))) return ['Hint only', 'queued']
  return ['Queued', 'queued']
}

/** Turn a plan into orbs: one per agent that has work, in the order agents first appear. */
export function buildAgentBodies(plan: OrchestrationPlan | null, directory: AgentContract[], g: Guardrails, host: Record<string, HostItemStatus> = {}): AgentBody[] {
  if (!plan) return []
  const order: string[] = []
  for (const w of plan.workItems) if (!order.includes(w.assignedAgentId)) order.push(w.assignedAgentId)

  return order.map((id, i) => {
    const agent = directory.find((a) => a.id === id)
    const items = plan.workItems.filter((w) => w.assignedAgentId === id)
    const [c1, c2] = colourFor(id)
    const [status, orb] = statusOf(agent, items, g, host)
    return {
      id,
      name: agent?.name ?? id,
      access: REGISTRATIONS[id]?.mode ?? null,
      accessShort: REGISTRATIONS[id] ? ACCESS_SHORT[REGISTRATIONS[id].mode] : 'not registered',
      costSummary: REGISTRATIONS[id] ? COST[REGISTRATIONS[id].mode] : 'Not registered yet.',
      planConfirmed: REGISTRATIONS[id]?.planConfirmed ?? false,
      needsConsent: REGISTRATIONS[id] ? requiresConsent(REGISTRATIONS[id].mode) : false,
      quality: QUALITY[id] ?? {},
      texture: lookFor(id).texture,
      capabilities: agent?.capabilities ?? [],
      status,
      orb,
      items,
      progress: progressOf(items),
      tokens: items.reduce((s, w) => s + w.estimatedTokens, 0),
      c1,
      c2,
      radius: 1.35 + Math.min(items.length, 4) * 0.3,
      orbit: 7.5 + i * 4.5,
      speed: 0.22 / (1 + i * 0.6),
      phase: PHASES[i % PHASES.length],
    }
  })
}

export function titleFor(request: UserRequest | null, fallback: string): string {
  if (!request) return fallback
  if (request.id === 'sample') return fallback
  const t = request.text.replace(/\s+/g, ' ').trim()
  return t.length > 42 ? `${t.slice(0, 40).trimEnd()}…` : t
}

export const formatTokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

export function timeAgo(iso: string, now = Date.now()): string {
  const m = Math.round((now - new Date(iso).getTime()) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  return `${Math.round(m / 60)} h ago`
}
