import type { OrchestrationPlan, WorkItem } from '../../types.js'
import type { AssignmentQuiz } from '../learning/quiz.js'
import { checkQuiz } from '../learning/quiz.ts'
import type { StudentGuardrailContext } from '../student-guardrails/contracts.js'
import { buildRequestBrief, prepareWorkItem } from './runtime.ts'
import type { BriefDisclosure, ContextDisclosure, WorkItemContext } from './runtime.js'
import { classifyDispatchError } from './dispatch-error.ts'
import type { DispatchFailure } from './dispatch-error.js'

export interface SessionPolicy {
  workKind: StudentGuardrailContext['workKind']
  assignmentPolicy: StudentGuardrailContext['assignmentPolicy']
  quiz?: AssignmentQuiz
  hint?: string
}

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

export interface TokenUsage {
  inputTokens: number | null
  outputTokens: number | null
}

export interface AgentOutput {
  summary: string
  artifact: string
  usage?: TokenUsage
}

export interface HostDispatchControls {
  /** Resolve from trusted host configuration. Existing sessions default to assignment mode. */
  mode?: 'assignment' | 'workspace'
  /** Approve only fields authorized for every agent that can receive this session's brief. */
  briefDisclosure?: BriefDisclosure
  approveContext?: (scope: { requestId: string; itemId: string; agentId: string }) => ContextDisclosure
  reviewOutput: (message: DispatchMessage, output: Readonly<AgentOutput>) => Promise<boolean>
}

type ItemOutcome =
  | { itemId: string; status: 'done'; output: AgentOutput }
  | { itemId: string; status: 'blocked' | 'waiting' | 'pending' | 'withheld' | 'cancelled' }
  | { itemId: string; status: 'failed'; error: DispatchFailure }
  | { itemId: string; status: 'guidance-only'; hint?: string }
  | { itemId: string; status: 'locked'; quiz: Omit<AssignmentQuiz, 'correctOptionId'> }

export type WorkResult = ItemOutcome & { usage: TokenUsage }

const unknownUsage: TokenUsage = { inputTokens: null, outputTokens: null }

/** The host supplies policies and reviewed quizzes. Voice and agent output never set them. */
export function createWorkSession(
  plan: OrchestrationPlan,
  policies: ReadonlyMap<string, SessionPolicy>,
  context: WorkItemContext,
  dispatch: (message: DispatchMessage) => Promise<AgentOutput>,
  controls: HostDispatchControls,
) {
  plan = structuredClone(plan)
  policies = structuredClone(policies)
  context = structuredClone(context)
  const brief = buildRequestBrief(plan.requestId, context, controls.briefDisclosure)
  const workspaceMode = controls.mode === 'workspace'
  if (workspaceMode && policies.size) {
    throw new Error('Workspace sessions cannot accept assignment policies.')
  }
  const items = orderedItems(plan.workItems)
  const results = new Map<string, WorkResult>()
  const passed = new Set<string>()
  const attempted = new Set<string>()
  const cancellation = new AbortController()
  let activeRun: Promise<WorkResult[]> | undefined

  for (const item of items) {
    if (workspaceMode) break
    const policy = policies.get(item.id)
    if (!policy) throw new Error(`Missing host policy for ${item.id}.`)
    if (policy.workKind === 'assessed' && policy.assignmentPolicy === 'implementation-allowed' && !policy.quiz) {
      throw new Error(`Missing reviewed quiz for ${item.id}.`)
    }
  }

  async function run(): Promise<WorkResult[]> {
    for (const item of items) {
      const previous = results.get(item.id)?.status
      if (previous === 'done' || previous === 'withheld' || previous === 'failed' || previous === 'cancelled') continue
      if (cancellation.signal.aborted) {
        results.set(item.id, { itemId: item.id, status: 'cancelled', usage: unknownUsage })
        continue
      }
      const policy = policies.get(item.id)
      const dependencies = (item.dependsOn ?? []).map(id => results.get(id))
      const upstreamSummaries = dependencies.flatMap(result =>
        result?.status === 'done' ? [result.output.summary] : [],
      )
      const itemPolicy = policy ? {
        workKind: policy.workKind,
        assignmentPolicy: policy.assignmentPolicy,
        quizPass: passed.has(item.id) ? { requestId: plan.requestId, itemId: item.id } : undefined,
      } : { mode: 'workspace' as const }
      const prepared = prepareWorkItem(plan, item.id, itemPolicy, { ...context, upstreamSummaries },
        dependencies.every(dependency => dependency?.status === 'done')
          ? () => controls.approveContext?.({ requestId: plan.requestId, itemId: item.id, agentId: item.assignedAgentId }) ?? {}
          : undefined, brief)
      let result: ItemOutcome
      let usage = unknownUsage
      if (prepared.status === 'blocked') {
        result = { itemId: item.id, status: 'blocked' }
      } else if (dependencies.some(dependency => dependency?.status !== 'done')) {
        result = { itemId: item.id, status: 'waiting' }
      } else if (prepared.status === 'guidance-only') {
        result = { itemId: item.id, status: 'guidance-only', hint: policy?.hint }
      } else if (prepared.status === 'locked') {
        const quiz = policy!.quiz!
        result = {
          itemId: item.id,
          status: 'locked',
          quiz: { question: quiz.question, options: quiz.options, hint: quiz.hint },
        }
      } else {
        const message: DispatchMessage = {
          requestId: plan.requestId,
          itemId: item.id,
          agentId: prepared.agentId,
          system: prepared.system,
          user: prepared.user,
          signal: cancellation.signal,
          attemptId: crypto.randomUUID(),
          attemptNumber: 1,
        }
        let dispatchReturned = false
        try {
          const raw = await waitForAttempt(message.signal, () => dispatch({ ...message }))
          dispatchReturned = true
          message.signal.throwIfAborted()
          usage = readUsage(raw?.usage) ?? unknownUsage
          if (typeof raw?.summary !== 'string' || typeof raw.artifact !== 'string') {
            result = { itemId: item.id, status: 'failed', error: { category: 'invalid_response', retryable: false } }
          } else {
            const output = Object.freeze({ summary: raw.summary, artifact: raw.artifact })
            const approved = await waitForAttempt(message.signal, () => controls.reviewOutput(message, output))
            message.signal.throwIfAborted()
            result = approved === true ? { itemId: item.id, status: 'done', output } : { itemId: item.id, status: 'withheld' }
          }
        } catch (error) {
          if (!dispatchReturned && !message.signal.aborted && error !== null && typeof error === 'object' && 'usage' in error) {
            usage = readUsage(error.usage) ?? usage
          }
          result = message.signal.aborted
            ? { itemId: item.id, status: 'cancelled' }
            : { itemId: item.id, status: 'failed', error: classifyDispatchError(error) }
        }
      }
      results.set(item.id, { ...result, usage })
    }
    return structuredClone(items.map(item => results.get(item.id)!))
  }

  return {
    run() {
      activeRun ??= run().finally(() => { activeRun = undefined })
      return activeRun
    },
    cancel() {
      cancellation.abort()
    },
    answerQuiz(itemId: string, optionId: string): boolean {
      const quiz = policies.get(itemId)?.quiz
      if (cancellation.signal.aborted || results.get(itemId)?.status !== 'locked' || !quiz || attempted.has(itemId) ||
          !quiz.options.some(option => option.id === optionId)) return false
      attempted.add(itemId)
      if (!checkQuiz(quiz, optionId)) return false
      passed.add(itemId)
      return true
    },
  }
}

function readUsage(value: unknown): TokenUsage | undefined {
  if (value === null || typeof value !== 'object') return
  const usage = value as Partial<Record<keyof TokenUsage, unknown>>
  return { inputTokens: tokenCount(usage.inputTokens), outputTokens: tokenCount(usage.outputTokens) }
}

function tokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

async function waitForAttempt<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  signal.throwIfAborted()
  let onAbort: () => void = () => {}
  const cancelled = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([cancelled, Promise.resolve().then(() => {
      signal.throwIfAborted()
      return work()
    })])
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

function orderedItems(items: readonly WorkItem[]): WorkItem[] {
  const byId = new Map(items.map(item => [item.id, item]))
  if (byId.size !== items.length) throw new Error('Plan contains duplicate work item IDs.')
  const pending = new Set<string>()
  const visited = new Set<string>()
  const ordered: WorkItem[] = []

  function visit(id: string) {
    if (visited.has(id)) return
    if (pending.has(id)) throw new Error(`Plan contains a dependency cycle at ${id}.`)
    const item = byId.get(id)
    if (!item) throw new Error(`Unknown plan dependency: ${id}.`)
    pending.add(id)
    for (const dependency of item.dependsOn ?? []) visit(dependency)
    pending.delete(id)
    visited.add(id)
    ordered.push(item)
  }
  for (const item of items) visit(item.id)
  return ordered
}
