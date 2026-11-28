import { createWorkSession } from '../features/environment/session.ts'
import type { HostDispatchControls, SessionPolicy } from '../features/environment/session.ts'
import type { OrchestrationPlan } from '../types.ts'
import type { Dispatch, RequestContext, SessionFactory } from './contracts.ts'

export interface WorkSessionOptions extends HostDispatchControls {
  policiesFor?: (plan: OrchestrationPlan) => ReadonlyMap<string, SessionPolicy>
}

/** Bind the guarded session to the host's existing session slot. */
export function createGuardedSessionFactory(options: WorkSessionOptions) {
  return ((plan: OrchestrationPlan, context: RequestContext, dispatch: Dispatch) =>
    createWorkSession(plan, options.policiesFor?.(plan) ?? new Map(), context, dispatch, options)
  ) satisfies SessionFactory
}
