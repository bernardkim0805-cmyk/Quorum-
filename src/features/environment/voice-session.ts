import type { OrchestrationAlgorithm } from '../algorithm/contracts.js'
import type { VoiceTranscript } from '../voice/contracts.js'
import { planVoiceRequest } from '../voice/preferences.ts'
import type { AgentContract, OrchestrationPlan, UserRequest } from '../../types.js'
import type { WorkItemContext } from './runtime.js'
import { createWorkSession } from './session.ts'
import type { AgentOutput, DispatchMessage, HostDispatchControls, SessionPolicy } from './session.js'

export interface VoiceSessionInput {
  transcript: VoiceTranscript
  request: UserRequest
  agents: AgentContract[]
  algorithm: OrchestrationAlgorithm
  context: WorkItemContext
  dispatch: (message: DispatchMessage) => Promise<AgentOutput>
  controls: HostDispatchControls
  resolvePolicies?: (plan: OrchestrationPlan) => ReadonlyMap<string, SessionPolicy> | Promise<ReadonlyMap<string, SessionPolicy>>
}

/** Connect a confirmed VoiceOS task to the host's planner and dispatch session. */
export async function prepareVoiceWorkSession(input: VoiceSessionInput) {
  const { transcript, request, agents, algorithm, context, dispatch, controls, resolvePolicies } = input
  // VoiceOS can supply a task instruction separately from the spoken settings.
  const taskText = request.text.trim() ? request.text : transcript.text
  const result = await planVoiceRequest(transcript, request, agents, algorithm, taskText)
  if (result.status !== 'planned') return result

  const policies = await resolvePolicies?.(result.plan) ?? new Map()
  const session = createWorkSession(result.plan, policies, {
    ...context,
    transcript: context.transcript ?? taskText,
  }, dispatch, controls)
  return { ...result, session }
}
