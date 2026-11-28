import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createQuorumHost } from '../src/integration/host.ts'
import { createSequentialSession, createSingleStepPlanner } from '../src/integration/fallback.ts'
import type { Dispatch, HostRun, HostView, RequestSource, Submission } from '../src/integration/contracts.ts'
import type { AgentContract } from '../src/types.ts'
import { createUIRequestSource } from '../src/features/ui/integration.ts'

const agent: AgentContract = { id: 'agent-1', name: 'Agent', capabilities: ['code'], status: 'connected' }
const ok: Dispatch = async (m) => ({ summary: `done ${m.itemId}`, artifact: 'artifact', usage: { inputTokens: 2, outputTokens: 4 } })

test('the UI request source drives the host end to end, as the integration README describes', async () => {
  const events: string[] = []
  const view: HostView = {
    renderRequest: (r) => void events.push(`request:${r.id}`),
    renderPlan: (p) => void events.push(`plan:${p.workItems.map((i) => i.status).join(',')}`),
    renderError: (e) => void events.push(`error:${e.message}`),
    renderItemStatus: (_r, item, status) => void events.push(`item:${item}:${status}`),
    renderResults: (_r, results) => void events.push(`results:${results.length}`),
  }
  const runs: HostRun[] = []
  const host = createQuorumHost({
    planner: createSingleStepPlanner(),
    agents: async () => [agent],
    sessions: createSequentialSession(),
    dispatch: ok,
    view,
    observers: [{ runFinished: (run) => void runs.push(run) }],
  })

  const { integration, source } = createUIRequestSource({ newId: () => 'ui-1', now: () => new Date('2026-01-01T00:00:00Z') })
  // Structural check: the UI source is a RequestSource for the host.
  const asSource: RequestSource = source
  const seen: Submission[] = []
  asSource.onSubmission((s) => void seen.push(s))
  host.connect({ requests: [source] })

  const request = await integration.submitInput({
    text: '  Plan my essay  ',
    preference: 'balanced',
    maxParallelAgents: 3,
    tradeoff: { qualityPercent: 50, tokenEfficiencyPercent: 50 },
  } as Parameters<typeof integration.submitInput>[0])

  assert.equal(request.text, 'Plan my essay')
  assert.deepEqual(request.preferences.tradeoff, { qualityPercent: 50, tokenEfficiencyPercent: 50 })
  assert.deepEqual(seen.map((s) => [s.request.id, s.context?.transcript]), [['ui-1', 'Plan my essay']])

  // let the host finish its async run
  for (let i = 0; i < 20 && runs.length === 0; i++) await new Promise((r) => setTimeout(r, 5))
  assert.equal(runs[0]?.status, 'completed')
  assert.deepEqual(events, ['request:ui-1', 'plan:queued', 'item:ui-1-1:running', 'item:ui-1-1:done', 'plan:done', 'results:1'])
})

test('an empty request is refused before it reaches the host', async () => {
  const { integration, source } = createUIRequestSource()
  let submitted = 0
  source.onSubmission(() => void submitted++)
  await assert.rejects(integration.submitInput({ text: '   ', preference: 'balanced', maxParallelAgents: 2 }))
  assert.equal(submitted, 0)
})
