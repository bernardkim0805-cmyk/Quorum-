// Mirrors of Justin's Student Guardrails, so the UI follows the same rules before they merge.
//
// - origin/justin/student-guardrails, src/features/student-guardrails/contracts.ts + implementation.ts
//   (StudentGuardrailContext, the four decisions, evaluateStudentGuardrails)
// - src/features/learning/quiz.ts (AssignmentQuiz, checkQuiz)
// - src/features/environment/session.ts (SessionPolicy: a reviewed quiz and hint per work item;
//   one quiz attempt per locked item)
//
// Copied rather than imported: the feature rules forbid importing another feature's implementation,
// and the branch is not on main yet. Replace with imports once it merges.

export type WorkKind = 'support' | 'assessed'
export type AssignmentPolicy = 'unknown' | 'no-assistance' | 'guidance-only' | 'implementation-allowed'

/** What the guardrails decide for one work item before any agent runs it. */
export type GuardDecision = 'allowed' | 'guidance-only' | 'locked' | 'blocked'

export interface QuizOption {
  id: string
  text: string
}

export interface AssignmentQuiz {
  question: string
  options: readonly QuizOption[]
  correctOptionId: string
  hint: string
}

/** Host-owned policy for one work item. Voice and agent output never set it. */
export interface SessionPolicy {
  workKind: WorkKind
  assignmentPolicy: AssignmentPolicy
  quiz?: AssignmentQuiz
  hint?: string
}

/** Same rule order as evaluateStudentGuardrails. Items without a policy are treated as allowed support work. */
export function decide(policy: SessionPolicy | undefined, quizPassed: boolean): GuardDecision {
  if (!policy) return 'allowed'
  if (policy.assignmentPolicy === 'no-assistance') return 'blocked'
  if (policy.assignmentPolicy !== 'implementation-allowed') return 'guidance-only'
  if (policy.workKind === 'support') return 'allowed'
  return quizPassed ? 'allowed' : 'locked'
}

export function checkQuiz(quiz: AssignmentQuiz, selectedOptionId: string): boolean {
  return quiz.options.some((o) => o.id === selectedOptionId) && selectedOptionId === quiz.correctOptionId
}

/** A project's guardrail state: the host's policies plus which quizzes were passed or already attempted. */
export interface Guardrails {
  policies: Record<string, SessionPolicy>
  passed: string[]
  attempted: string[]
}

export const NO_GUARDRAILS: Guardrails = { policies: {}, passed: [], attempted: [] }

export const decisionFor = (g: Guardrails, itemId: string): GuardDecision => decide(g.policies[itemId], g.passed.includes(itemId))
