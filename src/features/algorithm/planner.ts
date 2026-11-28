import type { AgentContract, OrchestrationPreferences, WorkItem } from '../../types.js'
import type { OrchestrationAlgorithm } from './contracts.js'

export interface AssignmentStep {
  id: string
  title: string
  description: string
  capability: string
  dependsOn: readonly string[]
}

export interface AgentProfile {
  agentId: string
  quality: number
  estimatedTokens: number
}

const presetQuality: Record<OrchestrationPreferences['preference'], number> = {
  quality: 80,
  balanced: 50,
  efficiency: 25,
  low_tokens: 0,
}

export function createAssignmentPlanner(
  steps: readonly AssignmentStep[],
  profiles: readonly AgentProfile[],
): OrchestrationAlgorithm {
  return {
    async createPlan(request, agents) {
      const { preferences } = request
      const quality = (preferences.tradeoff?.qualityPercent ?? presetQuality[preferences.preference]) / 100
      const connected = new Map(agents.filter(agent => agent.status === 'connected').map(agent => [agent.id, agent]))
      const choices = steps.map(step => ({
        step,
        profiles: profiles.filter(profile => supports(connected.get(profile.agentId), step)),
      }))
      const cheapest = choices.map(choice => {
        if (!choice.profiles.length) throw new Error(`No connected agent supports ${choice.step.capability}.`)
        return Math.min(...choice.profiles.map(profile => profile.estimatedTokens))
      })
      let reserved = cheapest.reduce((total, tokens) => total + tokens, 0)
      let remaining = preferences.tokenBudget ?? Infinity
      if (reserved > remaining) throw new Error('The estimated token budget cannot cover all assignment steps.')

      const workItems = choices.map(({ step, profiles }, index): WorkItem => {
        reserved -= cheapest[index]
        const score = (profile: AgentProfile) =>
          quality * profile.quality / 100 + (1 - quality) * cheapest[index] / profile.estimatedTokens
        const eligible = profiles.filter(profile => profile.estimatedTokens <= remaining - reserved)
        const selected = eligible.reduce((best, profile) => score(profile) > score(best) ? profile : best)
        remaining -= selected.estimatedTokens
        return {
          id: step.id,
          title: step.title,
          description: step.description,
          dependsOn: [...step.dependsOn],
          assignedAgentId: selected.agentId,
          estimatedTokens: selected.estimatedTokens,
          status: 'queued',
        }
      })
      return {
        requestId: request.id,
        rationale: `Selected connected agents using ${Math.round(quality * 100)}% quality and the estimated token budget.`,
        workItems,
      }
    },
  }
}

function supports(agent: AgentContract | undefined, step: AssignmentStep): boolean {
  return agent?.capabilities.includes(step.capability) === true
}
