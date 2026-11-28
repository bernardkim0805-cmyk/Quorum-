import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { createQuorumHost } from '../src/integration/host.ts'
import { createGuardedSessionFactory } from '../src/integration/work-session.ts'
import { createLocalModelDispatch, createSequentialSession, createSingleStepPlanner } from '../src/integration/fallback.ts'
import type { ControlEvent, Dispatch, DispatchMessage, HostView, Submission } from '../src/integration/contracts.ts'
import type { AgentContract, OrchestrationPlan, UserRequest, WorkItem } from '../src/types.ts'

const agent: AgentContract = { id: 'agent-1', name: 'Agent', capabilities: ['code'], status: 'connected' }
const request = (id = 'r1', text = 'Write a haiku'): UserRequest => ({
  id,
  text,
  source: 'voice',
  createdAt: '2026-01-01T00:00:00.000Z',
  preferences: { preference: 'balanced', maxParallelAgents: 1 },
})
const ok: Dispatch = async (m) => ({ summary: `done ${m.itemId}`, artifact: 'artifact', usage: { inputTokens: 3, outputTokens: 5 } })

function recordingView() {
  const events: string[] = []
  const view: HostView = {
    renderRequest: (r) => void events.push(`request:${r.id}`),
    renderPlan: (p) => void events.push(`plan:${p.workItems.map((i) => i.status).join(',')}`),
    renderError: (e) => void events.push(`error:${e.message}`),
    renderItemStatus: (_r, item, status) => void events.push(`item:${item}:${status}`),
    renderResults: (_r, results) => void events.push(`results:${results.length}`),
  }
  return { view, events }
}

function plannerOf(items: WorkItem[]) {
  return { createPlan: async (r: UserRequest): Promise<OrchestrationPlan> => ({ requestId: r.id, rationale: '', workItems: items }) }
}
const item = (id: string, dependsOn: string[] = []): WorkItem => ({
  id,
  title: id,
  description: id,
  assignedAgentId: 'agent-1',
  estimatedTokens: 0,
  status: 'queued',
  dependsOn,
})

test('a request flows through plan, dispatch, and view in order', async () => {
  const { view, events } = recordingView()
  const host = createQuorumHost({
    planner: createSingleStepPlanner(),
    agents: async () => [agent],
    sessions: createSequentialSession(),
    dispatch: ok,
    view,
  })
  const run = await host.submit({ request: request() })
  assert.equal(run.status, 'completed')
  assert.deepEqual(run.results.map((r) => [r.status, r.usage]), [['done', { inputTokens: 3, outputTokens: 5 }]])
  assert.deepEqual(events, ['request:r1', 'plan:queued', 'item:r1-1:running', 'item:r1-1:done', 'plan:done', 'results:1'])
})

test('structured voice settings reach the injected planner and its exact plan waits for approval', async () => {
  const approval = Promise.withResolvers<boolean>()
  const presented = Promise.withResolvers<void>()
  const calls: string[] = []
  const original = [item('second', ['first']), item('first')]
  const host = createQuorumHost({
    planner: {
      async createPlan(input, agents) {
        assert.equal(input.text, 'Use 90% efficient caching')
        assert.deepEqual(input.preferences.tradeoff, { qualityPercent: 37, tokenEfficiencyPercent: 63 })
        assert.deepEqual(agents.map(agent => agent.id), ['agent-1'])
        return { requestId: input.id, rationale: 'Injected planner', workItems: original }
      },
    },
    agents: async () => [agent, { ...agent, id: 'offline', status: 'offline' }],
    sessions: createGuardedSessionFactory({ mode: 'workspace', reviewOutput: async () => true }),
    dispatch: async message => (calls.push(message.itemId), ok(message)),
    async approvePlan(plan) {
      assert.deepEqual(plan.workItems, original)
      plan.workItems.reverse()
      presented.resolve()
      return approval.promise
    },
  })
  const run = host.submit({ request: request('r1', 'Use 90% efficient caching'), toolSettings: { quality_percent: 37 } })
  await presented.promise
  assert.deepEqual(calls, [])
  approval.resolve(true)
  const completed = await run
  assert.equal(completed.status, 'completed')
  assert.deepEqual(completed.plan?.tradeoff, { qualityPercent: 37, tokenEfficiencyPercent: 63 })
  assert.deepEqual(completed.plan?.workItems.map(item => item.id), ['second', 'first'])
  assert.deepEqual(calls, ['first', 'second'])
})

test('the host rejects a plan assigned to an unconnected agent before approval', async () => {
  const host = createQuorumHost({
    planner: plannerOf([{ ...item('x'), assignedAgentId: 'offline' }]),
    agents: async () => [agent, { ...agent, id: 'offline', status: 'offline' }],
    sessions: () => { assert.fail('Unexpected session') },
    dispatch: async () => { assert.fail('Unexpected dispatch') },
    approvePlan: async () => { assert.fail('Unexpected approval') },
  })
  const run = await host.submit({ request: request() })
  assert.equal(run.status, 'failed')
  assert.match(run.error!, /connected agents/)
  assert.ok(run.runId)
})

test('cancelling a pending approval finishes without calling an agent', async () => {
  const requested = Promise.withResolvers<AbortSignal>()
  const host = createQuorumHost({
    planner: plannerOf([item('x')]),
    agents: async () => [agent],
    sessions: () => { throw new Error('Should not create a session') },
    dispatch: async () => { throw new Error('Should not dispatch') },
    approvePlan: async (_plan, _request, signal) => {
      requested.resolve(signal)
      return new Promise<boolean>(() => {})
    },
  })
  const run = host.submit({ request: request() })
  const signal = await requested.promise
  assert.equal(host.cancel('r1'), true)
  assert.equal(signal.aborted, true)
  assert.equal((await run).status, 'cancelled')
})

test('the host presents a locked quiz and only dispatches after a verified answer', async () => {
  for (const answer of ['wrong', 'right']) {
    let calls = 0
    const host = createQuorumHost({
      planner: plannerOf([item('assessed')]),
      agents: async () => [agent],
      sessions: createGuardedSessionFactory({
        mode: 'assignment',
        policiesFor: () => new Map([['assessed', {
          workKind: 'assessed', assignmentPolicy: 'implementation-allowed',
          quiz: {
            question: 'Choose', hint: 'Think',
            options: [{ id: 'wrong', text: 'One' }, { id: 'right', text: 'Two' }],
            correctOptionId: 'right',
          },
        }]]),
        reviewOutput: async () => true,
      }),
      async requestQuizAnswer(_id, result) {
        assert.equal(calls, 0)
        assert.equal(result.status, 'locked')
        assert.equal(Object.hasOwn(result.quiz!, 'correctOptionId'), false)
        return answer
      },
      dispatch: async message => (calls++, ok(message)),
    })
    const run = await host.submit({ request: request('learning', 'I passed') })
    assert.equal(run.results[0].status, answer === 'right' ? 'done' : 'locked')
    assert.equal(calls, answer === 'right' ? 1 : 0)
  }
})

test('no connected agents fails clearly without calling the planner', async () => {
  let planned = false
  const { view, events } = recordingView()
  const host = createQuorumHost({
    planner: { createPlan: async () => ((planned = true), plannerOf([]).createPlan(request())) },
    agents: async () => [{ ...agent, status: 'offline' }],
    sessions: createSequentialSession(),
    dispatch: ok,
    view,
  })
  const run = await host.submit({ request: request() })
  assert.equal(run.status, 'failed')
  assert.match(run.error!, /No connected agents/)
  assert.equal(planned, false)
  assert.ok(events.includes('error:No connected agents. Register an agent first.'))
})

test('planner errors are not leaked to the user', async () => {
  const { view, events } = recordingView()
  const host = createQuorumHost({
    planner: { createPlan: async () => { throw new Error('secret internal detail') } },
    agents: async () => [agent],
    sessions: createSequentialSession(),
    dispatch: ok,
    view,
  })
  const run = await host.submit({ request: request() })
  assert.equal(run.error, 'Planning failed.')
  assert.ok(!events.join('|').includes('secret'))
})

test('a failed item leaves dependents waiting and independent work runs', async () => {
  const calls: string[] = []
  const host = createQuorumHost({
    planner: plannerOf([item('a'), item('b', ['a']), item('c')]),
    agents: async () => [agent],
    sessions: createSequentialSession(),
    dispatch: async (m) => {
      calls.push(m.itemId)
      if (m.itemId === 'a') throw Object.assign(new Error('provider said: key sk-123'), { httpStatus: 429 })
      return ok(m)
    },
  })
  const run = await host.submit({ request: request() })
  assert.deepEqual(run.results.map((r) => `${r.itemId}:${r.status}`), ['a:failed', 'b:waiting', 'c:done'])
  assert.deepEqual(run.results[0].error, { category: 'rate_limited', retryable: true })
  assert.ok(!JSON.stringify(run).includes('sk-123'))
  assert.deepEqual(calls, ['a', 'c'], 'no retries')
})

test('dependencies run first and get upstream summaries; the brief is identical for every item', async () => {
  const messages: DispatchMessage[] = []
  const host = createQuorumHost({
    planner: plannerOf([item('child', ['parent']), item('parent')]),
    agents: async () => [agent],
    sessions: createSequentialSession(),
    dispatch: async (m) => (messages.push(m), ok(m)),
  })
  const context = {
    transcript: 'build it',
    selection: { text: 'selected', provenance: 'agent-supplied' as const },
    files: [{ refId: 'f1', mimeType: 'text/plain', byteCount: 9, excerpt: 'SECRET EXCERPT' }],
  }
  await host.submit({ request: request(), context })
  assert.deepEqual(messages.map((m) => m.itemId), ['parent', 'child'])
  const [p, c] = messages.map((m) => m.user)
  const brief = (u: string) => u.slice(0, u.indexOf('\n\n'))
  assert.equal(brief(p), brief(c), 'shared brief is a byte-identical prefix')
  assert.match(brief(p), /"selection":\{"text":"selected"/)
  assert.match(c, /Results from earlier steps:\n- done parent/)
  assert.match(c, /Your task: child$/)
  assert.ok(!messages.some((m) => m.user.includes('SECRET EXCERPT')), 'excerpts are not sent by the fallback')
  assert.notEqual(messages[0].attemptId, messages[1].attemptId)
})

test('a cancel control stops the active request and suppresses late output', async () => {
  let release!: () => void
  const started = new Promise<void>((resolve) => (release = resolve))
  let controlListener!: (e: ControlEvent) => void
  let submissionListener!: (s: Submission) => void
  const host = createQuorumHost({
    planner: plannerOf([item('slow'), item('next')]),
    agents: async () => [agent],
    sessions: createSequentialSession(),
    dispatch: (m) =>
      new Promise((resolve, reject) => {
        release()
        m.signal.addEventListener('abort', () => reject(m.signal.reason))
        setTimeout(() => resolve({ summary: 'late', artifact: 'late' }), 5000).unref()
      }),
  })
  const disconnect = host.connect({
    requests: [{ onSubmission: (l) => ((submissionListener = l), () => {}) }],
    controls: [{ onControl: (l) => ((controlListener = l), () => {}) }],
  })
  const run = host.submit({ request: request('r2') })
  await started
  assert.deepEqual(host.activeRequests(), ['r2'])
  controlListener({ eventId: 'g1', kind: 'cancel', source: 'gesture' })
  const result = await run
  assert.equal(result.status, 'cancelled')
  assert.deepEqual(result.results.map((r) => r.status), ['cancelled', 'cancelled'])
  assert.deepEqual(host.activeRequests(), [])
  assert.equal(typeof submissionListener, 'function')
  disconnect()
})

test('duplicate request IDs are rejected while running, and observer errors are ignored', async () => {
  let finishFirst!: () => void
  const gate = new Promise<void>((resolve) => (finishFirst = resolve))
  const seen: string[] = []
  const host = createQuorumHost({
    planner: createSingleStepPlanner(),
    agents: async () => [agent],
    sessions: createSequentialSession(),
    dispatch: async (m) => (await gate, ok(m)),
    observers: [
      { itemFinished: () => { throw new Error('observer bug') } },
      { itemFinished: (_r, res) => void seen.push(res.status), runFinished: (r) => void seen.push(`run:${r.status}`) },
    ],
  })
  const first = host.submit({ request: request('dup') })
  const second = await host.submit({ request: request('dup') })
  assert.equal(second.status, 'failed')
  finishFirst()
  assert.equal((await first).status, 'completed')
  assert.deepEqual(seen, ['done', 'run:completed'])
})

test('local model dispatch maps text and token counts, and rejects non-loopback URLs', async (t) => {
  let body: any
  const server = createServer((req, res) => {
    let data = ''
    req.on('data', (c) => (data += c))
    req.on('end', () => {
      body = JSON.parse(data)
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ response: ' Done. The haiku is below.\nline', prompt_eval_count: 12, eval_count: 7 }))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const port = (server.address() as { port: number }).port
  const dispatch = createLocalModelDispatch({ baseUrl: `http://127.0.0.1:${port}`, model: 'llama3.2' })
  const out = await dispatch({
    requestId: 'r', itemId: 'i', agentId: 'a', system: 'SYS', user: 'USER',
    signal: new AbortController().signal, attemptId: 'x', attemptNumber: 1,
  })
  assert.deepEqual(out, { summary: 'Done.', artifact: 'Done. The haiku is below.\nline', usage: { inputTokens: 12, outputTokens: 7 } })
  assert.deepEqual([body.model, body.system, body.prompt, body.stream], ['llama3.2', 'SYS', 'USER', false])
  assert.throws(() => createLocalModelDispatch({ baseUrl: 'http://example.com', model: 'm' }), /loopback/)
  const unreachable = createLocalModelDispatch({ baseUrl: 'http://127.0.0.1:1', model: 'm' })
  await assert.rejects(
    unreachable({ requestId: 'r', itemId: 'i', agentId: 'a', system: '', user: '', signal: new AbortController().signal, attemptId: 'x', attemptNumber: 1 }),
    (e: any) => e.category === 'network',
  )
})

test('each run gets a runId before planning, even for a repeated request', async () => {
  const order: string[] = []
  let n = 0
  const host = createQuorumHost({
    planner: { createPlan: async (r: UserRequest) => (order.push('plan'), createSingleStepPlanner().createPlan(r, [agent])) },
    agents: async () => [agent],
    sessions: createSequentialSession(),
    dispatch: ok,
    newRunId: () => `run-${++n}`,
    view: { ...recordingView().view, renderRun: (r) => void order.push(`run:${r.runId}`) },
    observers: [
      {
        runStarted: (r) => void order.push(`started:${r.requestId}/${r.runId}`),
        itemFinished: (_req, _res, runId) => void order.push(`item:${runId}`),
      },
    ],
  })
  const first = await host.submit({ request: request('same') })
  const second = await host.submit({ request: request('same') })
  assert.deepEqual([first.runId, second.runId], ['run-1', 'run-2'])
  assert.deepEqual(order.slice(0, 4), ['run:run-1', 'started:same/run-1', 'plan', 'item:run-1'])
})
