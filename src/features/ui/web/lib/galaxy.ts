import type { AgentContract, OrchestrationPlan, UserRequest, WorkItem } from '../../../../types'
import type { LearnGate } from './mock'
import { ACCESS_SHORT, COST, QUALITY, REGISTRATIONS, requiresConsent, type AccessMode, type QualityCell, type StepType } from './bernard'

export type AgentStatus = 'Done' | 'Working' | 'Queued' | 'Offline' | 'Your turn' | 'Locked'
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

// Each agent gets its own marble so they can be told apart at a glance, not just by colour.
const TEXTURES: Record<string, MarbleTexture> = { 'claude-code': 'flame', codex: 'wave', gemini: 'stripes', 'local-model': 'disk' }
const SPARE_TEXTURES: MarbleTexture[] = ['flame', 'wave', 'stripes', 'disk']
// Starting angles on each orbit, spread so the marbles begin evenly around the centre.
const PHASES = [0.5, 2.4, 3.6, 5.85, 1.4, 4.6]

// Colour belongs to the agent, not its slot, so the local model (which runs the learn-gate check) is always the warm one.
const AGENT_COLOURS: Record<string, [string, string]> = {
  'claude-code': ['#CFE8FF', '#3D8BFF'],
  codex: ['#EAD9FF', '#9B5CFF'],
  gemini: ['#D4FFF1', '#1FC99A'],
  'local-model': ['#FFE7CC', '#FF8A3D'],
}
const SPARE: Array<[string, string]> = [
  ['#FFD6E4', '#FF4F8B'],
  ['#F2FFCC', '#A8D400'],
  ['#D9F3FF', '#22B8E0'],
]
export const colourFor = (id: string): [string, string] => {
  if (AGENT_COLOURS[id]) return AGENT_COLOURS[id]
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0
  return SPARE[Math.abs(h) % SPARE.length]
}

export const PROJECT_ID = 'project'

export function progressOf(items: WorkItem[]): number {
  if (!items.length) return 0
  return Math.round((items.filter((w) => w.status === 'done').length / items.length) * 100)
}

export interface GateState {
  gate: LearnGate
  passed: boolean
  gateAgentId: string | null
  lockedAgentId: string | null
  lockedTitle: string
}

export function gateState(plan: OrchestrationPlan | null, gate: LearnGate | null): GateState | null {
  if (!plan || !gate) return null
  const gateItem = plan.workItems.find((w) => w.id === gate.gateItemId)
  const locked = plan.workItems.find((w) => w.id === gate.lockedItemId)
  if (!gateItem || !locked) return null
  return {
    gate,
    passed: gateItem.status === 'done',
    gateAgentId: gateItem.assignedAgentId,
    lockedAgentId: locked.assignedAgentId,
    lockedTitle: locked.title,
  }
}

export const isLocked = (w: WorkItem, g: GateState | null) => !!g && !g.passed && w.id === g.gate.lockedItemId
export const isGateItem = (w: WorkItem, g: GateState | null) => !!g && w.id === g.gate.gateItemId

function statusOf(agent: AgentContract | undefined, items: WorkItem[], g: GateState | null): [AgentStatus, OrbState] {
  if (agent?.status === 'offline') return ['Offline', 'queued']
  if (items.length && items.every((w) => w.status === 'done')) return ['Done', 'done']
  if (items.some((w) => w.status === 'running')) return ['Working', 'working']
  const open = items.filter((w) => w.status !== 'done')
  if (open.some((w) => isGateItem(w, g))) return ['Your turn', 'waiting']
  if (open.length && open.every((w) => isLocked(w, g))) return ['Locked', 'queued']
  return ['Queued', 'queued']
}

/** Turn a plan into orbs: one per agent that has work, in the order agents first appear. */
export function buildAgentBodies(plan: OrchestrationPlan | null, directory: AgentContract[], g: GateState | null): AgentBody[] {
  if (!plan) return []
  const order: string[] = []
  for (const w of plan.workItems) if (!order.includes(w.assignedAgentId)) order.push(w.assignedAgentId)

  return order.map((id, i) => {
    const agent = directory.find((a) => a.id === id)
    const items = plan.workItems.filter((w) => w.assignedAgentId === id)
    const [c1, c2] = colourFor(id)
    const [status, orb] = statusOf(agent, items, g)
    return {
      id,
      name: agent?.name ?? id,
      access: REGISTRATIONS[id]?.mode ?? null,
      accessShort: REGISTRATIONS[id] ? ACCESS_SHORT[REGISTRATIONS[id].mode] : 'not registered',
      costSummary: REGISTRATIONS[id] ? COST[REGISTRATIONS[id].mode] : 'Not registered yet.',
      planConfirmed: REGISTRATIONS[id]?.planConfirmed ?? false,
      needsConsent: REGISTRATIONS[id] ? requiresConsent(REGISTRATIONS[id].mode) : false,
      quality: QUALITY[id] ?? {},
      texture: TEXTURES[id] ?? SPARE_TEXTURES[i % SPARE_TEXTURES.length],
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
