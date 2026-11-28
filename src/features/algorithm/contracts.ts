import type { AgentContract, OrchestrationPlan, UserRequest } from '../../types'

export interface OrchestrationAlgorithm {
  createPlan(request: UserRequest, agents: AgentContract[]): Promise<OrchestrationPlan>
}
