import type { OrchestrationPlan, UserRequest } from '../../../../types'
import type { LiveView } from './host'
import type { MockRun } from './mock'
import { CONNECTION_PROBLEMS, REGISTERED, REGISTRATIONS, QUALITY, type RegisteredAgent, type ConnectOption, type AccessMode, type StepMeta } from './bernard'

export const IS_DESKTOP = process.env.NEXT_PUBLIC_QUORUM_DESKTOP === '1'
export async function desktopRequest(data: unknown) {
  const response = await fetch('/api/desktop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  if (!response.ok) throw new Error((await response.json()).error ?? 'Desktop request failed.')
  return response
}
function applyConnection(record: RegisteredAgent) {
  const index = REGISTERED.findIndex((a) => a.agentId === record.agentId)
  if (index >= 0) REGISTERED[index] = record; else REGISTERED.push(record)
  REGISTRATIONS[record.agentId] = record
  CONNECTION_PROBLEMS.delete(record.agentId)
  QUALITY[record.agentId] = Object.fromEntries(['summarize', 'research', 'write', 'code', 'plan', 'check'].map((s) => [s, { score: 3, samples: 0 }]))
}
export async function loadDesktopConnections() {
  const response = await fetch('/api/desktop', { cache: 'no-store' })
  if (!response.ok) throw new Error('Could not load desktop connections.')
  const { connections } = await response.json()
  REGISTERED.splice(0)
  for (const key of Object.keys(REGISTRATIONS)) delete REGISTRATIONS[key]
  for (const c of connections) applyConnection(c)
}
export async function connectDesktop(option: ConnectOption, mode: AccessMode, model?: string, apiKey?: string) {
  const response = await desktopRequest({ action: 'connect', key: option.key, mode, model, apiKey, consent: true })
  const { connection } = await response.json()
  applyConnection(connection)
  return connection.model as string
}
export function startDesktopRun(request: UserRequest, view: LiveView, onPrepared: (data: { steps: Record<string, StepMeta>; planningTokens: number }) => void, onResult: (text: string) => void): MockRun {
  let cancelled = false
  let originalPlan: OrchestrationPlan | null = null
  let ready: Promise<void>
  view.renderRequest(request)
  ready = (async () => {
    try {
      const response = await desktopRequest({ action: 'prepare', request })
      const data = await response.json()
      if (cancelled) { await desktopRequest({ action: 'cancel', requestId: request.id }); return }
      originalPlan = data.plan
      onPrepared(data)
      view.renderPlan(data.plan)
    } catch (e) { view.renderPlan({ requestId: request.id, rationale: 'Connection required', workItems: [] }); view.renderError(e instanceof Error ? e : new Error('Planning failed.')) }
  })()
  const cancel = () => { cancelled = true; void desktopRequest({ action: 'cancel', requestId: request.id }).catch(() => {}) }
  return {
    cancel, stop: cancel,
    reassign() { view.renderError(new Error('Cancel and create a new plan to change agents.')) },
    unlock() { view.renderError(new Error('Assessed learning mode is not enabled in this desktop build.')) },
    approve() { void (async () => {
      await ready
      if (cancelled) return
      try {
        const response = await desktopRequest({ action: 'execute', requestId: request.id })
        const reader = response.body!.getReader()
        const decoder = new TextDecoder()
        let pending = ''
        while (true) {
          const { value, done } = await reader.read()
          pending += decoder.decode(value, { stream: !done })
          const lines = pending.split('\n'); pending = lines.pop() ?? ''
          for (const line of lines) if (line) {
            const data = JSON.parse(line)
            if (data.event?.kind === 'progress') {
              const e = data.event
              const status = e.status === 'queued' ? 'pending' : e.status === 'unresolved' ? 'failed' : e.status
              view.renderItemStatus?.(request.id, e.stepId, status)
            }
            if (data.result) {
              const result = data.result
              view.renderPlan({ requestId: request.id, rationale: result.plan.note, workItems: result.plan.steps.map((s: { id: string; description: string; assignedAgentId: string; status: string; dependsOn: string[] }) => ({ id: s.id, title: s.description, description: s.description, assignedAgentId: s.assignedAgentId, estimatedTokens: originalPlan?.workItems.find((w) => w.id === s.id)?.estimatedTokens ?? 0, status: s.status === 'done' ? 'done' : 'queued', dependsOn: s.dependsOn })) })
              onResult(result.receipt.engine.answer || 'No deliverable was produced. Check the failed steps.')
            }
            if (data.error) view.renderError(new Error(data.error))
          }
          if (done) break
        }
      } catch (e) { view.renderError(e instanceof Error ? e : new Error('Execution failed.')) }
    })() },
  }
}
