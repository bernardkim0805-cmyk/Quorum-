export interface StudentGuardrailContext {
  requestId: string
  itemId: string
  workKind: 'support' | 'assessed'
  assignmentPolicy: 'unknown' | 'no-assistance' | 'guidance-only' | 'implementation-allowed'
  quizPass?: { requestId: string; itemId: string }
}

export type StudentGuardrailDecision =
  | { status: 'allowed'; systemPrompt: string }
  | { status: 'guidance-only'; systemPrompt: string }
  | { status: 'locked'; systemPrompt: string }
  | { status: 'blocked' }
