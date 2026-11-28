import type { OrchestrationPlan, UserRequest } from '../../types'

export interface OrchestrationFeedback {
  request: UserRequest
  plan: OrchestrationPlan
  rating: 1 | 2 | 3 | 4 | 5
  notes?: string
}

export interface LearningBackend {
  submitFeedback(feedback: OrchestrationFeedback): Promise<void>
}
