import type { AgentContract, WorkItem } from '../../types'

export interface AgentRegistry {
  list(): Promise<AgentContract[]>
  connect(agent: AgentContract): Promise<void>
  disconnect(agentId: string): Promise<void>
}

export interface AgentExecutor {
  execute(item: WorkItem): Promise<{ itemId: string; output: string }>
}
