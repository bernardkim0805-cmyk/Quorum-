// Stand-in for the features that don't exist yet (agents, orchestration, learn gate).
// Everything here is sample data so the UI can be demoed alone.
// Swap `startMockOrchestrator` for the real orchestration feature once it lands.
import type { AgentContract, OrchestrationPlan, UserRequest, WorkItem } from '../../../../types'
import type { UIOrchestrationView } from '../../contracts'

/** Cached agent directory: loaded once, never re-fetched (the backend is too heavy to poll). */
export const AGENTS: AgentContract[] = [
  { id: 'planner', name: 'Planner', capabilities: ['task splitting', 'routing'], status: 'connected' },
  { id: 'frontend', name: 'Frontend', capabilities: ['React', 'UI'], status: 'connected' },
  { id: 'backend', name: 'Backend', capabilities: ['storage', 'search'], status: 'connected' },
  { id: 'tutor', name: 'Tutor', capabilities: ['learn gate', 'quizzes'], status: 'connected' },
]

/**
 * Which AI runs each agent, and the marble texture it gets. The shared contract has no model field yet,
 * so the UI keeps this until the router (Sharvesh) and the API wrapper (Bernard) report real assignments.
 */
export const AGENT_MODELS: Record<string, string> = {
  planner: 'Claude',
  frontend: 'Gemini',
  backend: 'Gemini',
  tutor: 'Claude',
}

/** The centre marble: VoiceOS holds the shared context every agent reads and writes. */
export const HUB_NAME = 'VoiceOS'

/**
 * A learn gate: the Tutor's work item keeps another item locked until the student
 * explains the concept in their own words. The shared contract has no field for this yet,
 * so the UI carries it here until the learning feature (Mars) defines it.
 */
export interface LearnGate {
  gateItemId: string
  lockedItemId: string
  concept: string
  question: string
}

export const SAMPLE_TITLE = 'Note-taking app'

export const SAMPLE_REQUEST: UserRequest = {
  id: 'sample',
  text: 'Help me build a note-taking app for my assignment, but don’t do the learning part for me.',
  source: 'voice',
  preferences: { preference: 'balanced', maxParallelAgents: 4 },
  createdAt: new Date(Date.now() - 12 * 60_000).toISOString(),
}

export const SAMPLE_PLAN: OrchestrationPlan = {
  requestId: 'sample',
  rationale:
    'Planning, screens and storage go to agents. The editor is the part you’re meant to learn, so it stays locked until you can explain React state.',
  workItems: [
    { id: 'w1', title: 'Build the task graph', description: 'Break the app into jobs and send each to the model best at it.', assignedAgentId: 'planner', estimatedTokens: 2400, status: 'done' },
    { id: 'w2', title: 'Note list screen', description: 'List notes with title, tag and last edited time.', assignedAgentId: 'frontend', estimatedTokens: 3800, status: 'done' },
    { id: 'w3', title: 'Editor screen', description: 'Edit a note. Uses the shared component contract.', assignedAgentId: 'frontend', estimatedTokens: 5200, status: 'queued' },
    { id: 'w4', title: 'Save notes locally', description: 'Persist notes to local storage.', assignedAgentId: 'backend', estimatedTokens: 2100, status: 'running' },
    { id: 'w5', title: 'Search by title and tag', description: 'Simple search over saved notes.', assignedAgentId: 'backend', estimatedTokens: 2600, status: 'queued' },
    { id: 'w6', title: 'React state check', description: 'Ask you to explain how state works before the editor unlocks. Hints only, never the answer.', assignedAgentId: 'tutor', estimatedTokens: 1500, status: 'queued' },
  ],
}

export const SAMPLE_GATE: LearnGate = {
  gateItemId: 'w6',
  lockedItemId: 'w3',
  concept: 'React state',
  question: 'In your own words: what is React state, and why does the screen update when it changes?',
}

const TEMPLATE: Array<Omit<WorkItem, 'id' | 'status'>> = [
  { title: 'Plan the work', description: 'Split the request into jobs and route each one.', assignedAgentId: 'planner', estimatedTokens: 2000 },
  { title: 'Build the interface', description: 'Screens and components for the request.', assignedAgentId: 'frontend', estimatedTokens: 4500 },
  { title: 'Build the data layer', description: 'Storage and logic behind the interface.', assignedAgentId: 'backend', estimatedTokens: 3500 },
  { title: 'Concept check', description: 'Ask you to explain the core idea before that part unlocks. Hints only, never the answer.', assignedAgentId: 'tutor', estimatedTokens: 1200 },
]

export interface MockRun {
  stop(): void
  /** The student passed the concept check: finish the gate and let the locked item run. */
  passGate(): void
}

/**
 * Fakes an orchestrator: advances work items one step at a time so status and progress move.
 * The gate item and the item it locks never advance on their own; they wait for `passGate`.
 */
function run(request: UserRequest, view: UIOrchestrationView, start: WorkItem[], gate: LearnGate | null, rationale: string, firstDelay: number): MockRun {
  let items = start
  let passed = false
  const plan = (): OrchestrationPlan => ({ requestId: request.id, rationale, workItems: items })
  const waiting = (w: WorkItem) => !passed && gate !== null && (w.id === gate.gateItemId || w.id === gate.lockedItemId)

  const first = setTimeout(() => view.renderPlan(plan()), firstDelay)
  const tick = setInterval(() => {
    const next = items.findIndex((w) => w.status !== 'done' && !waiting(w))
    if (next < 0) return
    items = items.map((w, i) => (i === next ? { ...w, status: w.status === 'queued' ? 'running' : 'done' } : w))
    view.renderPlan(plan())
  }, 2600)

  return {
    stop() {
      clearTimeout(first)
      clearInterval(tick)
    },
    passGate() {
      if (!gate || passed) return
      passed = true
      items = items.map((w) => (w.id === gate.gateItemId ? { ...w, status: 'done' } : w))
      view.renderPlan(plan())
    },
  }
}

export function startSampleRun(view: UIOrchestrationView): MockRun {
  return run(SAMPLE_REQUEST, view, SAMPLE_PLAN.workItems, SAMPLE_GATE, SAMPLE_PLAN.rationale, 0)
}

export function startMockOrchestrator(request: UserRequest, view: UIOrchestrationView): { run: MockRun; gate: LearnGate } {
  const n = Math.max(2, Math.min(TEMPLATE.length, request.preferences.maxParallelAgents))
  const picked = [TEMPLATE[0], ...TEMPLATE.slice(1, n - 1), TEMPLATE[TEMPLATE.length - 1]].slice(0, n)
  const items: WorkItem[] = picked.map((t, i) => ({ ...t, id: `${request.id}_${i}`, status: 'queued' }))
  const gateItem = items[items.length - 1]
  const lockedItem = items.length > 2 ? items[1] : items[0]
  const gate: LearnGate = {
    gateItemId: gateItem.id,
    lockedItemId: lockedItem.id,
    concept: 'the core idea',
    question: `Before “${lockedItem.title}” unlocks: explain in your own words how this part should work.`,
  }
  const rationale = `${n} agents share the work. “${lockedItem.title}” is the part you’ll learn from, so it waits until you explain it.`
  return { run: run(request, view, items, gate, rationale, 900), gate }
}
