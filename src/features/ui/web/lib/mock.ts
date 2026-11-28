// Stand-in for the features that don't exist yet (agents, orchestration, learn gate).
// Everything here is sample data so the UI can be demoed alone.
// Swap `startMockOrchestrator` for the real orchestration feature once it lands.
import type { AgentContract, OrchestrationPlan, UserRequest, WorkItem } from '../../../../types'
import type { UIOrchestrationView } from '../../contracts'
import type { StepMeta } from './bernard'

/**
 * Cached agent directory: loaded once, never re-fetched (the backend is too heavy to poll).
 * These are the agents Bernard's registration flow (bernard/claude) would save to .local/agents.json;
 * how each one is reached lives in REGISTRATIONS in ./bernard.
 */
export const AGENTS: AgentContract[] = [
  { id: 'claude-code', name: 'Claude Code', capabilities: ['plan', 'code', 'check'], status: 'connected' },
  { id: 'codex', name: 'Codex', capabilities: ['code'], status: 'connected' },
  { id: 'gemini', name: 'Gemini', capabilities: ['code', 'research'], status: 'connected' },
  { id: 'local-model', name: 'Local model', capabilities: ['check', 'summarize'], status: 'connected' },
]

/** The centre marble: VoiceOS holds the shared context every agent reads and writes. */
export const HUB_NAME = 'VoiceOS'

/**
 * A learn gate: a check step keeps another item locked until the student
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
    { id: 'w1', title: 'Build the task graph', description: 'Break the app into steps and send each to the model best at it.', assignedAgentId: 'claude-code', estimatedTokens: 2400, status: 'done' },
    { id: 'w2', title: 'Note list screen', description: 'List notes with title, tag and last edited time.', assignedAgentId: 'codex', estimatedTokens: 3800, status: 'done' },
    { id: 'w3', title: 'Editor screen', description: 'Edit a note. Uses the shared component contract.', assignedAgentId: 'codex', estimatedTokens: 5200, status: 'queued' },
    { id: 'w4', title: 'Save notes locally', description: 'Persist notes to local storage.', assignedAgentId: 'gemini', estimatedTokens: 2100, status: 'running' },
    { id: 'w5', title: 'Search by title and tag', description: 'Simple search over saved notes.', assignedAgentId: 'gemini', estimatedTokens: 2600, status: 'queued' },
    { id: 'w6', title: 'React state check', description: 'Ask you to explain how state works before the editor unlocks. Hints only, never the answer.', assignedAgentId: 'local-model', estimatedTokens: 1500, status: 'queued' },
  ],
}

/** Routing facts per step, in the shape of Sharvesh's onStepDone report (sample values). */
export const SAMPLE_STEPS: Record<string, StepMeta> = {
  w1: { stepType: 'plan', difficulty: 2, wave: 1, estCostUsd: 0.04 },
  w2: { stepType: 'code', difficulty: 2, wave: 2, estCostUsd: 0.06 },
  w3: { stepType: 'code', difficulty: 2, wave: 2, estCostUsd: 0.08 },
  w4: { stepType: 'code', difficulty: 1, wave: 2, estCostUsd: 0.02 },
  w5: { stepType: 'code', difficulty: 2, wave: 3, estCostUsd: 0.03 },
  w6: { stepType: 'check', difficulty: 1, wave: 3, estCostUsd: 0 },
}

export const SAMPLE_GATE: LearnGate = {
  gateItemId: 'w6',
  lockedItemId: 'w3',
  concept: 'React state',
  question: 'In your own words: what is React state, and why does the screen update when it changes?',
}

const TEMPLATE: Array<Omit<WorkItem, 'id' | 'status'> & { step: StepMeta }> = [
  { title: 'Plan the work', description: 'Split the request into steps and route each one.', assignedAgentId: 'claude-code', estimatedTokens: 2000, step: { stepType: 'plan', difficulty: 2, wave: 1, estCostUsd: 0.03 } },
  { title: 'Build the interface', description: 'Screens and components for the request.', assignedAgentId: 'codex', estimatedTokens: 4500, step: { stepType: 'code', difficulty: 2, wave: 2, estCostUsd: 0.07 } },
  { title: 'Build the data layer', description: 'Storage and logic behind the interface.', assignedAgentId: 'gemini', estimatedTokens: 3500, step: { stepType: 'code', difficulty: 1, wave: 2, estCostUsd: 0.03 } },
  { title: 'Concept check', description: 'Ask you to explain the core idea before that part unlocks. Hints only, never the answer.', assignedAgentId: 'local-model', estimatedTokens: 1200, step: { stepType: 'check', difficulty: 1, wave: 3, estCostUsd: 0 } },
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

export function startMockOrchestrator(request: UserRequest, view: UIOrchestrationView): { run: MockRun; gate: LearnGate; steps: Record<string, StepMeta> } {
  const n = Math.max(2, Math.min(TEMPLATE.length, request.preferences.maxParallelAgents))
  const picked = [TEMPLATE[0], ...TEMPLATE.slice(1, n - 1), TEMPLATE[TEMPLATE.length - 1]].slice(0, n)
  const items: WorkItem[] = picked.map(({ step: _step, ...t }, i) => ({ ...t, id: `${request.id}_${i}`, status: 'queued' }))
  const steps = Object.fromEntries(picked.map((t, i) => [`${request.id}_${i}`, t.step]))
  const gateItem = items[items.length - 1]
  const lockedItem = items.length > 2 ? items[1] : items[0]
  const gate: LearnGate = {
    gateItemId: gateItem.id,
    lockedItemId: lockedItem.id,
    concept: 'the core idea',
    question: `Before “${lockedItem.title}” unlocks: explain in your own words how this part should work.`,
  }
  const rationale = `${n} agents share the work. “${lockedItem.title}” is the part you’ll learn from, so it waits until you explain it.`
  return { run: run(request, view, items, gate, rationale, 900), gate, steps }
}
