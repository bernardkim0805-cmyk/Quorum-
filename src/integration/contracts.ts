/**
 * Integration seams for the end-to-end path:
 *   request source → planner → work session → agent dispatch → view
 *
 * Each feature branch plugs in by implementing one seam. Shapes match what the
 * branches already export, so their code fits without adapters where noted.
 * See src/integration/README.md for which branch fills which seam.
 */
import type { AgentContract, OrchestrationPlan, UserRequest } from '../types.ts'
import type { OrchestrationAlgorithm } from '../features/algorithm/contracts.ts'
import type { UIOrchestrationView } from '../features/ui/contracts.ts'
import type { VoiceOSToolSettings } from '../features/voice/preferences.ts'
import type { AssignmentQuiz } from '../features/learning/quiz.ts'

/**
 * Approved context captured with a request: VoiceOS selected text and attached
 * files. Field names match `WorkItemContext` on justin/student-guardrails.
 * Never contains file paths.
 */
export interface RequestContext {
  transcript?: string
  selection?: { text: string; provenance: 'agent-supplied' | 'adapter-read' }
  files?: Array<{ refId: string; mimeType: string; byteCount: number; excerpt?: string }>
}

export interface Submission {
  request: UserRequest
  context?: RequestContext
  toolSettings?: VoiceOSToolSettings
}

/** Produces requests: the VoiceOS bridge, the UI text box, a CLI. */
export interface RequestSource {
  onSubmission(listener: (submission: Submission) => void): () => void
}

/** Explicit user controls: camera gestures, voice, UI buttons. */
export interface ControlEvent {
  eventId: string
  kind: 'cancel'
  /** Omit to cancel every active request. */
  requestId?: string
  source: 'gesture' | 'voice' | 'ui'
}

export interface ControlSource {
  onControl(listener: (event: ControlEvent) => void): () => void
}

/** One agent call. Same shape as `DispatchMessage` on justin/student-guardrails. */
export interface DispatchMessage {
  requestId: string
  itemId: string
  agentId: string
  system: string
  user: string
  signal: AbortSignal
  attemptId: string
  attemptNumber: number
}

/** Provider-reported counts; unknown stays null, never 0. */
export interface TokenUsage {
  inputTokens: number | null
  outputTokens: number | null
}

export interface AgentOutput {
  summary: string
  artifact: string
  usage?: TokenUsage
}

/** Runs one agent call. Connection adapters (bernard/claude) implement this. */
export type Dispatch = (message: DispatchMessage) => Promise<AgentOutput>

export type ItemStatus =
  | 'done'
  | 'failed'
  | 'cancelled'
  | 'waiting'
  | 'pending'
  | 'blocked'
  | 'withheld'
  | 'guidance-only'
  | 'locked'

/** Structurally compatible with `WorkResult` on justin/student-guardrails. */
export interface ItemResult {
  itemId: string
  status: ItemStatus
  usage: TokenUsage
  output?: AgentOutput
  /** Redacted: a category, never a provider message. */
  error?: { category: string; retryable: boolean }
  quiz?: Omit<AssignmentQuiz, 'correctOptionId'>
}

/** Runs one plan. `createWorkSession` on justin/student-guardrails satisfies this. */
export interface WorkSession {
  run(): Promise<ItemResult[]>
  cancel(): void
  answerQuiz?(itemId: string, optionId: string): boolean
}

export type SessionFactory = (plan: OrchestrationPlan, context: RequestContext, dispatch: Dispatch) => WorkSession

/** The UI contract plus optional live progress. feature/ui implements the base view. */
export interface HostView extends UIOrchestrationView {
  /** Called once per run, before planning. */
  renderRun?(run: RunInfo): void
  renderItemStatus?(requestId: string, itemId: string, status: ItemStatus | 'running'): void
  renderResults?(requestId: string, results: readonly ItemResult[]): void
}

/**
 * Identifies one execution. `runId` is allocated by the host before planning,
 * so repeating the same request produces a new run.
 */
export interface RunInfo {
  requestId: string
  runId: string
}

/** Telemetry and learning hooks. Errors thrown here are ignored. */
export interface HostObserver {
  runStarted?(run: RunInfo): void
  itemFinished?(requestId: string, result: ItemResult, runId: string): void
  runFinished?(run: HostRun): void
}

export interface HostRun {
  requestId: string
  /** Absent only when the request was rejected before a run started (already running). */
  runId?: string
  status: 'completed' | 'failed' | 'cancelled'
  plan?: OrchestrationPlan
  results: ItemResult[]
  /** Short, safe message when status is 'failed'. */
  error?: string
}

export interface QuorumHostOptions {
  planner: OrchestrationAlgorithm
  /** Currently registered agents; only `connected` ones are offered to the planner. */
  agents: () => Promise<AgentContract[]>
  sessions: SessionFactory
  dispatch: Dispatch
  /** Production hosts supply an approval handler. The development CLI omits it. */
  approvePlan?: (plan: OrchestrationPlan, request: UserRequest, signal: AbortSignal) => Promise<boolean>
  /** Collects an explicit answer from the UI. Omit to return locked results. */
  requestQuizAnswer?: (requestId: string, item: ItemResult, signal: AbortSignal) => Promise<string | undefined>
  view?: HostView
  observers?: HostObserver[]
  /** Overridable for tests; defaults to a random UUID. */
  newRunId?: () => string
}
