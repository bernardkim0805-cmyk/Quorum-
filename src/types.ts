export type Preference = 'quality' | 'balanced' | 'efficiency' | 'low_tokens'

export interface OrchestrationTradeoff {
  qualityPercent: number
  tokenEfficiencyPercent: number
}

export interface OrchestrationPreferences {
  preference: Preference
  maxParallelAgents: number
  tokenBudget?: number
  tradeoff?: OrchestrationTradeoff
}

export interface UserRequest {
  id: string
  text: string
  source: 'voice' | 'text' | 'camera'
  preferences: OrchestrationPreferences
  createdAt: string
}

export interface AgentContract {
  id: string
  name: string
  capabilities: string[]
  status: 'connected' | 'offline'
}

export interface WorkItem {
  id: string
  title: string
  description: string
  assignedAgentId: string
  estimatedTokens: number
  status: 'queued' | 'running' | 'done'
  dependsOn?: readonly string[]
}

export interface OrchestrationPlan {
  requestId: string
  rationale: string
  workItems: WorkItem[]
  tradeoff?: OrchestrationTradeoff
}
