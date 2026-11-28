import type { OrchestrationAlgorithm } from '../algorithm/contracts.js'
import type { VoiceTranscript } from '../voice/contracts.js'
import { planHostRequest } from '../voice/preferences.ts'
import type { VoiceOSToolSettings } from '../voice/preferences.js'
import type { AgentContract, OrchestrationPlan, UserRequest } from '../../types.js'
import type { WorkItemContext } from './runtime.js'
import { createWorkSession } from './session.ts'
import type { AgentOutput, DispatchMessage, HostDispatchControls, SessionPolicy } from './session.js'

export interface HostSessionInput {
  request: UserRequest
  toolSettings?: VoiceOSToolSettings
  agents: AgentContract[]
  algorithm: OrchestrationAlgorithm
  context: WorkItemContext
  dispatch: (message: DispatchMessage) => Promise<AgentOutput>
  controls: HostDispatchControls
  resolvePolicies?: (plan: OrchestrationPlan) => ReadonlyMap<string, SessionPolicy> | Promise<ReadonlyMap<string, SessionPolicy>>
}

export interface VoiceSessionInput extends HostSessionInput {
  transcript: VoiceTranscript
}

/** Connect a confirmed VoiceOS task to the host's planner and dispatch session. */
export async function prepareVoiceWorkSession(input: VoiceSessionInput) {
  const { transcript, request } = input
  if (!transcript.isFinal) return { status: 'waiting' } as const
  return prepareHostWorkSession({
    ...input,
    request: { ...request, source: 'voice', text: request.text.trim() ? request.text : transcript.text },
  })
}

/** One host entry point, with the planner and dispatcher supplied by the host. */
export async function prepareHostWorkSession(input: HostSessionInput) {
  const { request, agents, algorithm, toolSettings, context, dispatch, controls, resolvePolicies } = input
  const result = await planHostRequest(request, agents, algorithm, toolSettings)
  if (result.status !== 'planned') return result

  const policies = await resolvePolicies?.(result.plan) ?? new Map()
  const session = createWorkSession(result.plan, policies, {
    ...context,
    transcript: context.transcript ?? request.text,
  }, dispatch, controls)
  return { ...result, session }
}
