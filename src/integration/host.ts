/**
 * The Quorum host: wires a request through planning, the work session, agent
 * dispatch, and the view. Every collaborator is injected (see contracts.ts).
 */
import type { OrchestrationPlan, WorkItem } from '../types.ts'
import { readRequestPreferences } from '../features/voice/preferences.ts'
import type {
  ControlSource,
  Dispatch,
  HostObserver,
  HostRun,
  ItemResult,
  QuorumHostOptions,
  RequestSource,
  Submission,
  WorkSession,
} from './contracts.ts'

export interface QuorumHost {
  /** Runs one request end to end. Never rejects; failures come back as a `failed` run. */
  submit(submission: Submission): Promise<HostRun>
  /** Cancels an active request. Returns false if it isn't running. */
  cancel(requestId: string): boolean
  /** Subscribes to request and control sources; returns an unsubscribe function. */
  connect(sources: { requests?: RequestSource[]; controls?: ControlSource[] }): () => void
  activeRequests(): string[]
}

interface ActiveRun {
  session?: WorkSession
  controller: AbortController
}

export function createQuorumHost(options: QuorumHostOptions): QuorumHost {
  const { planner, sessions, dispatch, view } = options
  const observers = options.observers ?? []
  const newRunId = options.newRunId ?? (() => crypto.randomUUID())
  const active = new Map<string, ActiveRun>()

  function notify<K extends keyof HostObserver>(hook: K, ...args: Parameters<NonNullable<HostObserver[K]>>) {
    for (const observer of observers) {
      try {
        ;(observer[hook] as ((...a: unknown[]) => void) | undefined)?.(...args)
      } catch {
        // Observers must never break a run.
      }
    }
  }

  function finish(run: HostRun): HostRun {
    notify('runFinished', run)
    return run
  }

  async function submit({ request, context, toolSettings }: Submission): Promise<HostRun> {
    const requestId = request.id
    if (active.has(requestId)) {
      return { requestId, status: 'failed', results: [], error: 'This request is already running.' }
    }
    const state: ActiveRun = { controller: new AbortController() }
    const { signal } = state.controller
    active.set(requestId, state)
    const runId = newRunId()
    try {
      view?.renderRun?.({ requestId, runId })
      notify('runStarted', { requestId, runId })

      let plan: OrchestrationPlan
      try {
        const settings = readRequestPreferences(request, toolSettings)
        if (settings.status === 'invalid') throw new HostError(settings.message)
        request = { ...request, preferences: settings.preferences }
        view?.renderRequest(structuredClone(request))
        const agents = (await options.agents()).filter((agent) => agent.status === 'connected')
        if (signal.aborted) return finish({ requestId, runId, status: 'cancelled', results: [] })
        if (agents.length === 0) throw new HostError('No connected agents. Register an agent first.')
        const eligibleAgentIds = new Set(agents.map(agent => agent.id))
        plan = structuredClone(await planner.createPlan(request, agents))
        if (plan.requestId !== requestId || plan.workItems.some(item => !eligibleAgentIds.has(item.assignedAgentId))) {
          throw new HostError('The plan does not match this request or its connected agents.')
        }
        if (settings.preferences.tradeoff) plan.tradeoff = settings.preferences.tradeoff
      } catch (error) {
        if (signal.aborted) return finish({ requestId, runId, status: 'cancelled', results: [] })
        const message = error instanceof HostError ? error.message : 'Planning failed.'
        view?.renderError(new Error(message))
        return finish({ requestId, runId, status: 'failed', results: [], error: message })
      }
      if (signal.aborted) return finish({ requestId, runId, status: 'cancelled', plan, results: [] })
      view?.renderPlan(structuredClone(plan))
      const approve = options.approvePlan
      if (approve) {
        const approved = await untilCancelled(signal, () => approve(structuredClone(plan), structuredClone(request), signal))
        if (approved !== true) return finish({ requestId, runId, status: 'cancelled', plan, results: [] })
      }
      if (signal.aborted) return finish({ requestId, runId, status: 'cancelled', plan, results: [] })

      let results: ItemResult[]
      try {
        const assignments = new Map(plan.workItems.map(item => [item.id, item.assignedAgentId]))
        const tracked: Dispatch = (message) => {
          if (message.requestId !== requestId || assignments.get(message.itemId) !== message.agentId) {
            return Promise.reject({ category: 'permission_denied', retryable: false })
          }
          view?.renderItemStatus?.(requestId, message.itemId, 'running')
          return dispatch(message)
        }
        const session = sessions(plan, { ...context, transcript: context?.transcript ?? request.text }, tracked)
        state.session = session
        if (signal.aborted) session.cancel()
        results = await session.run()
        const ask = options.requestQuizAnswer
        if (ask && session.answerQuiz) {
          const prompted = new Set<string>()
          while (!signal.aborted) {
            const locked = results.find(item => item.status === 'locked' && item.quiz && !prompted.has(item.itemId))
            if (!locked) break
            prompted.add(locked.itemId)
            view?.renderItemStatus?.(requestId, locked.itemId, 'locked')
            const answer = await untilCancelled(signal, () => ask(requestId, structuredClone(locked), signal))
            if (signal.aborted || (answer !== undefined && session.answerQuiz(locked.itemId, answer))) {
              results = await session.run()
            }
          }
        }
      } catch {
        const message = 'The work session stopped unexpectedly.'
        view?.renderError(new Error(message))
        return finish({ requestId, runId, status: 'failed', plan, results: [], error: message })
      }

      for (const result of results) {
        view?.renderItemStatus?.(requestId, result.itemId, result.status)
        notify('itemFinished', requestId, result, runId)
      }
      const finalPlan = withStatuses(plan, results)
      view?.renderPlan(finalPlan)
      view?.renderResults?.(requestId, results)
      const cancelled = signal.aborted || results.some((r) => r.status === 'cancelled')
      return finish({ requestId, runId, status: cancelled ? 'cancelled' : 'completed', plan: finalPlan, results })
    } catch {
      return finish(signal.aborted
        ? { requestId, runId, status: 'cancelled', results: [] }
        : { requestId, runId, status: 'failed', results: [], error: 'The host could not complete the request.' })
    } finally {
      active.delete(requestId)
    }
  }

  function cancel(requestId: string): boolean {
    const state = active.get(requestId)
    if (!state) return false
    state.controller.abort()
    state.session?.cancel()
    return true
  }

  function connect(sources: { requests?: RequestSource[]; controls?: ControlSource[] }): () => void {
    const unsubscribers = [
      ...(sources.requests ?? []).map((source) => source.onSubmission((submission) => void submit(submission))),
      ...(sources.controls ?? []).map((source) =>
        source.onControl((event) => {
          if (event.kind !== 'cancel') return
          const targets = event.requestId ? [event.requestId] : [...active.keys()]
          for (const id of targets) cancel(id)
        }),
      ),
    ]
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
  }

  return { submit, cancel, connect, activeRequests: () => [...active.keys()] }
}

async function untilCancelled<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T | undefined> {
  if (signal.aborted) return
  let cancel!: () => void
  const cancelled = new Promise<undefined>(resolve => {
    cancel = () => resolve(undefined)
    signal.addEventListener('abort', cancel, { once: true })
  })
  try {
    return await Promise.race([cancelled, Promise.resolve().then(() => signal.aborted ? undefined : work())])
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

/** Errors whose message is safe to show the user. */
export class HostError extends Error {}

/** Maps session results onto the shared WorkItem status the UI already understands. */
function withStatuses(plan: OrchestrationPlan, results: readonly ItemResult[]): OrchestrationPlan {
  const byId = new Map(results.map((r) => [r.itemId, r.status]))
  return {
    ...plan,
    workItems: plan.workItems.map((item): WorkItem => ({ ...item, status: byId.get(item.id) === 'done' ? 'done' : 'queued' })),
  }
}
