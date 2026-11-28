// Stand-in for the features that aren't wired into the UI yet (agents, orchestration, guardrails).
// Everything here is sample data so the UI can be demoed alone.
// Swap `startMockOrchestrator` for the real orchestration feature once it lands.
import type { AgentContract, OrchestrationPlan, UserRequest, WorkItem } from '../../../../types'
import type { LiveView } from './host'
import { CONNECTION_PROBLEMS, QUALITY, REGISTERED, displayName, type StepMeta } from './bernard'
import { NO_GUARDRAILS, decisionFor, type Guardrails } from './justin'

/**
 * Cached agent directory: loaded once, never re-fetched (the backend is too heavy to poll).
 * Built from whatever is registered (see REGISTERED in ./bernard), so each agent is named
 * after its model, and anything registered can take any part of the work.
 */
export function agentDirectory(): AgentContract[] {
  return REGISTERED.map((a) => ({
    id: a.agentId,
    name: displayName(a),
    capabilities: Object.keys(QUALITY[a.agentId] ?? {}),
    status: CONNECTION_PROBLEMS.has(a.agentId) ? 'offline' : 'connected',
  }))
}

/** The centre marble: VoiceOS holds the shared context every agent reads and writes. */
export const HUB_NAME = 'VoiceOS'

export const SAMPLE_TITLE = 'Note-taking app'

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const req = (id: string, text: string, minutes: number, preference: UserRequest['preferences']['preference'] = 'balanced'): UserRequest => ({
  id,
  text,
  source: 'voice',
  preferences: { preference, maxParallelAgents: 4 },
  createdAt: ago(minutes),
})

export interface MockRun {
  stop(): void
  /** Hand every step assigned to one agent over to another (the user picked a different model). */
  reassign(fromAgentId: string, toAgentId: string): void
  /** The student passed this item's quiz: the guardrails now allow it, so it can run. */
  unlock(itemId: string): void
  /** The user approved the plan: work may start (main README section 4). */
  approve(): void
  /** The user cancelled before or during the run: nothing further starts. */
  cancel(): void
}

/**
 * Fakes an orchestrator: advances work items one step at a time so status and progress move.
 * Items the guardrails hold back (locked, guidance-only, blocked) never run on their own;
 * a locked item runs only after `unlock`, like Justin's work session after a verified quiz pass.
 */
function run(
  request: UserRequest,
  view: LiveView,
  start: WorkItem[],
  guard: Guardrails,
  rationale: string,
  firstDelay: number,
  awaitApproval = false,
): MockRun {
  let items = start
  let approved = !awaitApproval
  let cancelled = false
  const unlocked = new Set(guard.passed)
  const plan = (): OrchestrationPlan => ({ requestId: request.id, rationale, workItems: items })
  // Held by the guardrails, or its agent can't be reached right now (it resumes once reconnected).
  const held = (w: WorkItem) =>
    decisionFor({ ...guard, passed: [...unlocked] }, w.id) !== 'allowed' || CONNECTION_PROBLEMS.has(w.assignedAgentId)

  // Report held items the way the host does (locked, hint only, blocked).
  const reportHeld = () => {
    for (const w of items) {
      if (w.status === 'done') continue
      const d = decisionFor({ ...guard, passed: [...unlocked] }, w.id)
      if (d !== 'allowed') view.renderItemStatus?.(request.id, w.id, d)
      // A lost connection is not a dependency wait: the item stays queued and the agent shows Can't connect.
      else if (w.status === 'running') view.renderItemStatus?.(request.id, w.id, 'running')
      else view.renderItemStatus?.(request.id, w.id, 'pending')
    }
  }
  const first = setTimeout(() => {
    view.renderPlan(plan())
    reportHeld()
  }, firstDelay)
  // A step can start only once every step it depends on is done.
  const ready = (w: WorkItem) => (w.dependsOn ?? []).every((d) => items.find((x) => x.id === d)?.status === 'done')
  const tick = setInterval(() => {
    if (!approved || cancelled) return
    const next = items.findIndex((w) => w.status !== 'done' && !held(w) && (w.status === 'running' || ready(w)))
    if (next < 0) return reportHeld()
    items = items.map((w, i) => (i === next ? { ...w, status: w.status === 'queued' ? 'running' : 'done' } : w))
    view.renderItemStatus?.(request.id, items[next].id, items[next].status === 'done' ? 'done' : 'running')
    view.renderPlan(plan())
  }, 2600)

  return {
    stop() {
      clearTimeout(first)
      clearInterval(tick)
    },
    reassign(from, to) {
      items = items.map((w) => (w.assignedAgentId === from ? { ...w, assignedAgentId: to } : w))
      view.renderPlan(plan())
    },
    unlock(itemId) {
      unlocked.add(itemId)
    },
    approve() {
      if (!cancelled) approved = true
    },
    cancel() {
      cancelled = true
      clearTimeout(first)
      clearInterval(tick)
      for (const w of items) if (w.status !== 'done') view.renderItemStatus?.(request.id, w.id, 'cancelled')
    },
  }
}

// ---------- new requests ----------

/** `deps` are indexes into this list; they become WorkItem.dependsOn ids (main's shared types). */
const TEMPLATE: Array<Omit<WorkItem, 'id' | 'status' | 'dependsOn'> & { step: StepMeta; deps: number[] }> = [
  { title: 'Plan the work', description: 'Split the request into steps and route each one.', assignedAgentId: 'claude-code', estimatedTokens: 2000, deps: [], step: { stepType: 'plan', difficulty: 2, wave: 1, estCostUsd: 0.03 } },
  { title: 'Build the interface', description: 'Screens and components for the request.', assignedAgentId: 'codex', estimatedTokens: 4500, deps: [0], step: { stepType: 'code', difficulty: 2, wave: 2, estCostUsd: 0.07 } },
  { title: 'Build the data layer', description: 'Storage and logic behind the interface.', assignedAgentId: 'gemini', estimatedTokens: 3500, deps: [0], step: { stepType: 'code', difficulty: 1, wave: 2, estCostUsd: 0.03 } },
  { title: 'Write the README', description: 'Summarise how to run and use the project.', assignedAgentId: 'local-model', estimatedTokens: 1200, deps: [1, 2], step: { stepType: 'summarize', difficulty: 1, wave: 3, estCostUsd: 0 } },
]

/** A rough stand-in for the tokens the planner itself used; real runs report actual usage. */
export const PLANNING_TOKENS_ESTIMATE = 1200

/**
 * New requests have no reviewed quizzes yet (only the host can supply those), so every step is
 * treated as support work. Assessed items appear once the course's policies are loaded.
 */
export function startMockOrchestrator(request: UserRequest, view: LiveView): { run: MockRun; guard: Guardrails; steps: Record<string, StepMeta> } {
  const n = Math.max(2, Math.min(TEMPLATE.length, request.preferences.maxParallelAgents))
  const picked = TEMPLATE.slice(0, n)
  const id = (i: number) => `${request.id}_${i}`
  const items: WorkItem[] = picked.map(({ step: _step, deps, ...t }, i) => ({
    ...t,
    id: id(i),
    status: 'queued',
    dependsOn: deps.filter((d) => d < picked.length).map(id),
  }))
  const steps = Object.fromEntries(picked.map((t, i) => [`${request.id}_${i}`, t.step]))
  const rationale = `${n} agents share the work, each on the step it scores best at.`
  // New plans wait for the user's approval before any agent starts.
  return { run: run(request, view, items, NO_GUARDRAILS, rationale, 900, true), guard: NO_GUARDRAILS, steps }
}

// ---------- the project list ----------

/** A project as the sidebar knows it: one request and everything the agents did for it. */
export interface SeedProject {
  title: string
  request: UserRequest
  plan: OrchestrationPlan
  guard: Guardrails
  steps: Record<string, StepMeta>
}

/** Example projects so the sidebar has history to show. All synthetic, including the quizzes. */
export const SAMPLE_PROJECTS: SeedProject[] = [
  {
    title: SAMPLE_TITLE,
    request: req('sample', 'Help me build a note-taking app for my assignment, but don’t do the learning part for me.', 12),
    plan: {
      requestId: 'sample',
      rationale: 'Planning, screens and storage go to agents. The editor is assessed, so it stays locked until you pass its quiz on React state.',
      workItems: [
        { id: 'w1', title: 'Build the task graph', description: 'Break the app into steps and send each to the model best at it.', assignedAgentId: 'claude-code', estimatedTokens: 2400, status: 'done' },
        { id: 'w2', title: 'Note list screen', description: 'List notes with title, tag and last edited time.', assignedAgentId: 'codex', estimatedTokens: 3800, status: 'done' },
        { id: 'w3', title: 'Editor screen', description: 'Edit a note. Uses the shared component contract.', assignedAgentId: 'codex', estimatedTokens: 5200, status: 'queued' },
        { id: 'w4', title: 'Save notes locally', description: 'Persist notes to local storage.', assignedAgentId: 'gemini', estimatedTokens: 2100, status: 'running' },
        { id: 'w5', title: 'Search by title and tag', description: 'Simple search over saved notes.', assignedAgentId: 'gemini', estimatedTokens: 2600, status: 'queued' },
        { id: 'w6', title: 'Write the README', description: 'How to run the app and where each screen lives.', assignedAgentId: 'local-model', estimatedTokens: 1500, status: 'queued' },
      ],
    },
    guard: {
      policies: {
        w3: {
          workKind: 'assessed',
          assignmentPolicy: 'implementation-allowed',
          quiz: {
            question: 'In React, what happens when you call a state setter like setNotes(newNotes)?',
            options: [
              { id: 'a', text: 'The variable changes, but the screen only updates after a reload.' },
              { id: 'b', text: 'React stores the new value and re-renders the component, so the screen shows it.' },
              { id: 'c', text: 'It edits the page directly without re-rendering anything.' },
              { id: 'd', text: 'Nothing happens until you call render() yourself.' },
            ],
            correctOptionId: 'b',
            hint: 'Think about what React does after state changes, not what happens to the variable.',
          },
        },
      },
      passed: [],
      attempted: [],
    },
    steps: {
      w1: { stepType: 'plan', difficulty: 2, wave: 1, estCostUsd: 0.04 },
      w2: { stepType: 'code', difficulty: 2, wave: 2, estCostUsd: 0.06 },
      w3: { stepType: 'code', difficulty: 2, wave: 2, estCostUsd: 0.08 },
      w4: { stepType: 'code', difficulty: 1, wave: 2, estCostUsd: 0.02 },
      w5: { stepType: 'code', difficulty: 2, wave: 3, estCostUsd: 0.03 },
      w6: { stepType: 'summarize', difficulty: 1, wave: 3, estCostUsd: 0 },
    },
  },
  {
    title: 'Physics lab report',
    request: req('lab', 'Help me write up my pendulum lab, but I want to do the error analysis myself.', 26 * 60, 'quality'),
    plan: {
      requestId: 'lab',
      rationale: 'Research and the method go to agents. The uncertainty analysis is assessed and locked behind a quiz; the discussion gets hints only, as the course requires.',
      workItems: [
        { id: 'l1', title: 'Find the pendulum period formula', description: 'Collect the small-angle formula and its assumptions.', assignedAgentId: 'gemini', estimatedTokens: 1800, status: 'done' },
        { id: 'l2', title: 'Draft the method section', description: 'Write up the setup and procedure from your notes.', assignedAgentId: 'claude-code', estimatedTokens: 2600, status: 'running' },
        { id: 'l3', title: 'Uncertainty analysis', description: 'Propagate the timing and length errors into g.', assignedAgentId: 'claude-code', estimatedTokens: 2200, status: 'queued' },
        { id: 'l4', title: 'Discussion section', description: 'Interpret your result against the accepted value of g.', assignedAgentId: 'local-model', estimatedTokens: 1100, status: 'queued' },
      ],
    },
    guard: {
      policies: {
        l3: {
          workKind: 'assessed',
          assignmentPolicy: 'implementation-allowed',
          quiz: {
            question: 'You find g from T² (g = 4π²L/T²). If T has a 1% uncertainty, roughly what is the uncertainty in g?',
            options: [
              { id: 'a', text: 'About 0.5%' },
              { id: 'b', text: 'About 1%' },
              { id: 'c', text: 'About 2%' },
              { id: 'd', text: 'It can’t be estimated' },
            ],
            correctOptionId: 'c',
            hint: 'When a quantity is squared, its percentage uncertainty is multiplied by the power.',
          },
        },
        l4: { workKind: 'assessed', assignmentPolicy: 'guidance-only', hint: 'Compare your g with 9.81 m/s² and name the biggest source of error first.' },
      },
      passed: [],
      attempted: [],
    },
    steps: {
      l1: { stepType: 'research', difficulty: 1, wave: 1, estCostUsd: 0.02 },
      l2: { stepType: 'write', difficulty: 2, wave: 2, estCostUsd: 0.05 },
      l3: { stepType: 'write', difficulty: 2, wave: 3, estCostUsd: 0.04 },
      l4: { stepType: 'write', difficulty: 2, wave: 3, estCostUsd: 0 },
    },
  },
  {
    title: 'Flashcard quiz app',
    request: req('cards', 'Build a flashcard app for my bio exam, but let me write the spaced-repetition logic.', 2 * 24 * 60),
    plan: {
      requestId: 'cards',
      rationale: 'Screens and storage went to agents. The review scheduler unlocked after you passed its quiz on spaced repetition.',
      workItems: [
        { id: 'c1', title: 'Plan the app', description: 'Split the app into screens, storage and scheduling.', assignedAgentId: 'claude-code', estimatedTokens: 1900, status: 'done' },
        { id: 'c2', title: 'Card editor and deck list', description: 'Create, edit and group cards into decks.', assignedAgentId: 'codex', estimatedTokens: 4100, status: 'done' },
        { id: 'c3', title: 'Review scheduler', description: 'Pick which cards come up next.', assignedAgentId: 'codex', estimatedTokens: 2400, status: 'done' },
        { id: 'c4', title: 'Study stats screen', description: 'Show streaks and cards due today.', assignedAgentId: 'local-model', estimatedTokens: 1000, status: 'done' },
      ],
    },
    guard: {
      policies: {
        c3: {
          workKind: 'assessed',
          assignmentPolicy: 'implementation-allowed',
          quiz: {
            question: 'In spaced repetition, what should happen to a card’s review gap after you answer it correctly?',
            options: [
              { id: 'a', text: 'The gap grows' },
              { id: 'b', text: 'The gap resets to one day' },
              { id: 'c', text: 'The gap stays the same' },
            ],
            correctOptionId: 'a',
            hint: 'Each correct answer is evidence you remember it for longer.',
          },
        },
      },
      passed: ['c3'],
      attempted: ['c3'],
    },
    steps: {
      c1: { stepType: 'plan', difficulty: 1, wave: 1, estCostUsd: 0.03 },
      c2: { stepType: 'code', difficulty: 2, wave: 2, estCostUsd: 0.06 },
      c3: { stepType: 'code', difficulty: 2, wave: 3, estCostUsd: 0.04 },
      c4: { stepType: 'code', difficulty: 1, wave: 2, estCostUsd: 0 },
    },
  },
  {
    title: 'Portfolio website',
    request: req('folio', 'Set up my portfolio site, but I want to learn the CSS layout part.', 6 * 24 * 60, 'low_tokens'),
    plan: {
      requestId: 'folio',
      rationale: 'Scaffolding and write-ups went to agents; the grid layout unlocked after you passed its CSS grid quiz.',
      workItems: [
        { id: 'p1', title: 'Scaffold the site', description: 'Pages, routing and build setup.', assignedAgentId: 'codex', estimatedTokens: 2300, status: 'done' },
        { id: 'p2', title: 'Project write-ups', description: 'Summarise three projects from your notes.', assignedAgentId: 'gemini', estimatedTokens: 2000, status: 'done' },
        { id: 'p3', title: 'Grid layout', description: 'Lay out the project cards.', assignedAgentId: 'codex', estimatedTokens: 1500, status: 'done' },
        { id: 'p4', title: 'Contact page', description: 'A simple form that opens your email.', assignedAgentId: 'local-model', estimatedTokens: 900, status: 'done' },
      ],
    },
    guard: {
      policies: {
        p3: {
          workKind: 'assessed',
          assignmentPolicy: 'implementation-allowed',
          quiz: {
            question: 'In CSS grid, what does a 1fr track take?',
            options: [
              { id: 'a', text: 'One pixel' },
              { id: 'b', text: 'One share of the leftover space' },
              { id: 'c', text: 'The width of its content' },
            ],
            correctOptionId: 'b',
            hint: 'fr stands for a fraction of what’s left after fixed tracks.',
          },
        },
      },
      passed: ['p3'],
      attempted: ['p3'],
    },
    steps: {
      p1: { stepType: 'code', difficulty: 1, wave: 1, estCostUsd: 0.03 },
      p2: { stepType: 'summarize', difficulty: 1, wave: 1, estCostUsd: 0.01 },
      p3: { stepType: 'code', difficulty: 1, wave: 2, estCostUsd: 0.02 },
      p4: { stepType: 'code', difficulty: 1, wave: 1, estCostUsd: 0 },
    },
  },
]

/** Keeps an example project moving (or held by its guardrails) like a live run would. */
export function startProjectRun(seed: SeedProject, view: LiveView): MockRun {
  return run(seed.request, view, seed.plan.workItems, seed.guard, seed.plan.rationale, 0)
}

// ---------- project files ----------

/**
 * A file attached to a project. Same core fields as `RequestContext.files` on main's integration host
 * (refId, mimeType, byteCount) plus what the list shows. The UI never reads file contents or paths.
 */
export interface ProjectFile {
  refId: string
  name: string
  mimeType: string
  byteCount: number
  addedAt: string
  /** Captured by VoiceOS with a request, or added by hand from the sidebar. */
  source: 'voiceos' | 'added'
}

const file = (refId: string, name: string, mimeType: string, byteCount: number, minutes: number, source: ProjectFile['source'] = 'voiceos'): ProjectFile => ({
  refId,
  name,
  mimeType,
  byteCount,
  addedAt: ago(minutes),
  source,
})

/** Sample files for the example projects. Names and sizes are made up. */
export const SAMPLE_FILES: Record<string, ProjectFile[]> = {
  sample: [
    file('f-brief', 'Assignment 3 brief.pdf', 'application/pdf', 248_000, 14),
    file('f-starter', 'starter-code.zip', 'application/zip', 1_420_000, 14),
    file('f-wire', 'editor-wireframe.png', 'image/png', 386_000, 40, 'added'),
    file('f-rubric', 'Marking rubric.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 61_000, 60 * 3, 'added'),
  ],
  lab: [
    file('f-data', 'pendulum-trials.csv', 'text/csv', 9_400, 26 * 60),
    file('f-handout', 'Lab 4 handout.pdf', 'application/pdf', 512_000, 27 * 60, 'added'),
    file('f-setup', 'setup-photo.jpg', 'image/jpeg', 2_100_000, 27 * 60, 'added'),
  ],
  cards: [
    file('f-deck', 'bio-unit2-terms.csv', 'text/csv', 18_200, 2 * 24 * 60),
    file('f-notes', 'Cell biology notes.md', 'text/markdown', 12_800, 2 * 24 * 60, 'added'),
  ],
  folio: [
    file('f-cv', 'Resume 2026.pdf', 'application/pdf', 140_000, 6 * 24 * 60, 'added'),
    file('f-shots', 'project-screenshots.zip', 'application/zip', 6_800_000, 6 * 24 * 60, 'added'),
    file('f-about', 'about-me.txt', 'text/plain', 1_900, 6 * 24 * 60),
  ],
}
