import type { OrchestrationPlan, Preference, UserRequest } from '../../types'

export interface UIRequestInput {
  text: string
  preference: Preference
  maxParallelAgents: number
}

export interface UIOrchestrationView {
  renderRequest(request: UserRequest): void
  renderPlan(plan: OrchestrationPlan): void
  renderError(error: Error): void
}

export interface UIIntegration {
  mount(view: UIOrchestrationView): Promise<void>
  unmount(): void
  submitInput(input: UIRequestInput): Promise<UserRequest>
}
