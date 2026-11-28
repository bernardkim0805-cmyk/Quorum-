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

// ---------- the project list ----------

/** A project as the sidebar knows it: one request and everything the agents did for it. */
export interface SeedProject {
  title: string
  request: UserRequest
  plan: OrchestrationPlan
  gate: LearnGate | null
  steps: Record<string, StepMeta>
}

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const req = (id: string, text: string, minutes: number, preference: UserRequest['preferences']['preference'] = 'balanced'): UserRequest => ({
  id,
  text,
  source: 'voice',
  preferences: { preference, maxParallelAgents: 4 },
  createdAt: ago(minutes),
})

/** Example projects so the sidebar has history to show. All synthetic. */
export const SAMPLE_PROJECTS: SeedProject[] = [
  { title: SAMPLE_TITLE, request: SAMPLE_REQUEST, plan: SAMPLE_PLAN, gate: SAMPLE_GATE, steps: SAMPLE_STEPS },
  {
    title: 'Physics lab report',
    request: req('lab', 'Help me write up my pendulum lab, but I want to do the error analysis myself.', 26 * 60, 'quality'),
    plan: {
      requestId: 'lab',
      rationale: 'Research and drafting go to agents. The uncertainty analysis is yours, so it waits until you can explain error propagation.',
      workItems: [
        { id: 'l1', title: 'Find the pendulum period formula', description: 'Collect the small-angle formula and its assumptions.', assignedAgentId: 'gemini', estimatedTokens: 1800, status: 'done' },
        { id: 'l2', title: 'Draft the method section', description: 'Write up the setup and procedure from your notes.', assignedAgentId: 'claude-code', estimatedTokens: 2600, status: 'running' },
        { id: 'l3', title: 'Uncertainty analysis', description: 'Propagate the timing and length errors into g.', assignedAgentId: 'claude-code', estimatedTokens: 2200, status: 'queued' },
        { id: 'l4', title: 'Error propagation check', description: 'Ask you to explain how measurement errors combine. Hints only, never the answer.', assignedAgentId: 'local-model', estimatedTokens: 1100, status: 'queued' },
      ],
    },
    gate: {
      gateItemId: 'l4',
      lockedItemId: 'l3',
      concept: 'error propagation',
      question: 'In your own words: when you square the period to find g, what happens to its percentage error, and why?',
    },
    steps: {
      l1: { stepType: 'research', difficulty: 1, wave: 1, estCostUsd: 0.02 },
      l2: { stepType: 'write', difficulty: 2, wave: 2, estCostUsd: 0.05 },
      l3: { stepType: 'write', difficulty: 2, wave: 3, estCostUsd: 0.04 },
      l4: { stepType: 'check', difficulty: 1, wave: 2, estCostUsd: 0 },
    },
  },
  {
    title: 'Flashcard quiz app',
    request: req('cards', 'Build a flashcard app for my bio exam, but let me write the spaced-repetition logic.', 2 * 24 * 60),
    plan: {
      requestId: 'cards',
      rationale: 'Screens and storage went to agents. You wrote the spaced-repetition logic after explaining how review intervals grow.',
      workItems: [
        { id: 'c1', title: 'Plan the app', description: 'Split the app into screens, storage and scheduling.', assignedAgentId: 'claude-code', estimatedTokens: 1900, status: 'done' },
        { id: 'c2', title: 'Card editor and deck list', description: 'Create, edit and group cards into decks.', assignedAgentId: 'codex', estimatedTokens: 4100, status: 'done' },
        { id: 'c3', title: 'Review scheduler', description: 'Pick which cards come up next.', assignedAgentId: 'codex', estimatedTokens: 2400, status: 'done' },
        { id: 'c4', title: 'Spaced repetition check', description: 'Ask you to explain why review gaps get longer. Hints only, never the answer.', assignedAgentId: 'local-model', estimatedTokens: 1000, status: 'done' },
      ],
    },
    gate: {
      gateItemId: 'c4',
      lockedItemId: 'c3',
      concept: 'spaced repetition',
      question: 'In your own words: why should the gap before the next review grow each time you get a card right?',
    },
    steps: {
      c1: { stepType: 'plan', difficulty: 1, wave: 1, estCostUsd: 0.03 },
      c2: { stepType: 'code', difficulty: 2, wave: 2, estCostUsd: 0.06 },
      c3: { stepType: 'code', difficulty: 2, wave: 3, estCostUsd: 0.04 },
      c4: { stepType: 'check', difficulty: 1, wave: 2, estCostUsd: 0 },
    },
  },
  {
    title: 'Portfolio website',
    request: req('folio', 'Set up my portfolio site, but I want to learn the CSS layout part.', 6 * 24 * 60, 'low_tokens'),
    plan: {
      requestId: 'folio',
      rationale: 'Scaffolding and content went to agents; you built the grid layout after explaining how CSS grid tracks size.',
      workItems: [
        { id: 'p1', title: 'Scaffold the site', description: 'Pages, routing and build setup.', assignedAgentId: 'codex', estimatedTokens: 2300, status: 'done' },
        { id: 'p2', title: 'Project write-ups', description: 'Summarise three projects from your notes.', assignedAgentId: 'gemini', estimatedTokens: 2000, status: 'done' },
        { id: 'p3', title: 'Grid layout', description: 'Lay out the project cards.', assignedAgentId: 'codex', estimatedTokens: 1500, status: 'done' },
        { id: 'p4', title: 'CSS grid check', description: 'Ask you to explain how grid tracks size. Hints only, never the answer.', assignedAgentId: 'local-model', estimatedTokens: 900, status: 'done' },
      ],
    },
    gate: {
      gateItemId: 'p4',
      lockedItemId: 'p3',
      concept: 'CSS grid',
      question: 'In your own words: what does 1fr mean in a grid track?',
    },
    steps: {
      p1: { stepType: 'code', difficulty: 1, wave: 1, estCostUsd: 0.03 },
      p2: { stepType: 'summarize', difficulty: 1, wave: 1, estCostUsd: 0.01 },
      p3: { stepType: 'code', difficulty: 1, wave: 2, estCostUsd: 0.02 },
      p4: { stepType: 'check', difficulty: 1, wave: 1, estCostUsd: 0 },
    },
  },
]

/** Keeps an example project moving (or waiting on the student) like a live run would. */
export function startProjectRun(seed: SeedProject, view: UIOrchestrationView): MockRun {
  return run(seed.request, view, seed.plan.workItems, seed.gate, seed.plan.rationale, 0)
}
