import type { OrchestrationPlan, WorkItem } from '../../types.js'
import type { AssignmentQuiz } from '../learning/quiz.js'
import { checkQuiz } from '../learning/quiz.js'
import type { StudentGuardrailContext } from '../student-guardrails/contracts.js'
import { prepareWorkItem } from './runtime.js'
import type { ContextDisclosure, WorkItemContext } from './runtime.js'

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
}

export interface AgentOutput {
  summary: string
  artifact: string
}

export interface HostDispatchControls {
  /** Resolve from trusted host configuration. Existing sessions default to assignment mode. */
  mode?: 'assignment' | 'workspace'
  approveContext?: (scope: { requestId: string; itemId: string; agentId: string }) => ContextDisclosure
  reviewOutput: (message: DispatchMessage, output: Readonly<AgentOutput>) => Promise<boolean>
}

export type WorkResult =
  | { itemId: string; status: 'done'; output: AgentOutput }
  | { itemId: string; status: 'blocked' | 'waiting' | 'pending' | 'withheld' }
  | { itemId: string; status: 'guidance-only'; hint?: string }
  | { itemId: string; status: 'locked'; quiz: Omit<AssignmentQuiz, 'correctOptionId'> }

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
  const workspaceMode = controls.mode === 'workspace'
  if (workspaceMode && policies.size) {
    throw new Error('Workspace sessions cannot accept assignment policies.')
  }
  const items = orderedItems(plan.workItems)
  const results = new Map<string, WorkResult>()
  const passed = new Set<string>()
  const attempted = new Set<string>()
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
      if (previous === 'done' || previous === 'withheld') continue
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
          : undefined)
      let result: WorkResult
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
        const message = {
          requestId: plan.requestId,
          itemId: item.id,
          agentId: prepared.agentId,
          system: prepared.system,
          user: prepared.user,
        }
        const raw = await dispatch({ ...message })
        const output = Object.freeze({ summary: raw.summary, artifact: raw.artifact })
        result = typeof output.summary === 'string' && typeof output.artifact === 'string' &&
          await controls.reviewOutput(message, output) === true
          ? { itemId: item.id, status: 'done', output }
          : { itemId: item.id, status: 'withheld' }
      }
      results.set(item.id, result)
    }
    return structuredClone(items.map(item => results.get(item.id) ?? { itemId: item.id, status: 'pending' }))
  }

  return {
    run() {
      activeRun ??= run().finally(() => { activeRun = undefined })
      return activeRun
    },
    answerQuiz(itemId: string, optionId: string): boolean {
      const quiz = policies.get(itemId)?.quiz
      if (results.get(itemId)?.status !== 'locked' || !quiz || attempted.has(itemId) ||
          !quiz.options.some(option => option.id === optionId)) return false
      attempted.add(itemId)
      if (!checkQuiz(quiz, optionId)) return false
      passed.add(itemId)
      return true
    },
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
