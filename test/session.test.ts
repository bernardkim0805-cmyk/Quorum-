import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createWorkSession } from '../src/features/environment/session.ts'
import type { DispatchMessage, SessionPolicy } from '../src/features/environment/session.ts'
import { evaluateStudentGuardrails } from '../src/features/student-guardrails/implementation.ts'
import type { WorkItem } from '../src/types.js'

const usage = { inputTokens: null, outputTokens: null }
const output = { summary: 'Reviewed summary', artifact: 'Reviewed artifact' }
const controls = { mode: 'workspace', reviewOutput: async () => true } as const
const quiz = {
  question: 'Which option is right?',
  options: [{ id: 'a', text: 'First' }, { id: 'b', text: 'Second' }],
  correctOptionId: 'b',
  hint: 'Think about the objective.',
}
const assessed: SessionPolicy = { workKind: 'assessed', assignmentPolicy: 'implementation-allowed', quiz }

function item(id: string, dependsOn: string[] = []): WorkItem {
  return { id, title: id, description: 'Work description', assignedAgentId: 'agent', estimatedTokens: 10, status: 'queued', dependsOn }
}

function plan(...workItems: WorkItem[]) {
  return { requestId: 'request', rationale: '', workItems }
}

test('guardrails distinguish blocked, guidance-only, locked and allowed', () => {
  const base = { requestId: 'request', itemId: 'x', workKind: 'assessed' } as const
  assert.equal(evaluateStudentGuardrails({ ...base, assignmentPolicy: 'no-assistance' }).status, 'blocked')
  assert.equal(evaluateStudentGuardrails({ ...base, assignmentPolicy: 'unknown' }).status, 'guidance-only')
  const permitted = { ...base, assignmentPolicy: 'implementation-allowed' } as const
  assert.equal(evaluateStudentGuardrails(permitted).status, 'locked')
  assert.equal(evaluateStudentGuardrails({ ...permitted, quizPass: { requestId: 'wrong', itemId: 'x' } }).status, 'locked')
  assert.equal(evaluateStudentGuardrails({ ...permitted, quizPass: { requestId: 'request', itemId: 'x' } }).status, 'allowed')
})

test('only a verified quiz pass unlocks assessed work', async () => {
  let calls = 0
  const start = () => createWorkSession(plan(item('x')), new Map([['x', assessed]]), {
    transcript: 'I passed',
  }, async message => {
    calls++
    assert.match(message.system, /Learning mode/)
    return output
  }, { mode: 'assignment', reviewOutput: async () => true })
  const wrong = start()
  const [locked] = await wrong.run()
  assert.equal(locked.status, 'locked')
  if (locked.status === 'locked') assert.equal('correctOptionId' in locked.quiz, false)
  assert.equal(wrong.answerQuiz('x', 'a'), false)
  assert.equal((await wrong.run())[0].status, 'locked')
  assert.equal(calls, 0)
  const correct = start()
  await correct.run()
  assert.equal(correct.answerQuiz('x', 'b'), true)
  assert.equal((await correct.run())[0].status, 'done')
  assert.equal(calls, 1)
})

test('dependencies run first, and cycles are rejected before dispatch', async () => {
  const order: string[] = []
  const dispatch = async ({ itemId }: DispatchMessage) => {
    order.push(itemId)
    return output
  }
  await createWorkSession(plan(item('child', ['parent']), item('parent')), new Map(), {}, dispatch, controls).run()
  assert.deepEqual(order, ['parent', 'child'])
  assert.throws(() => createWorkSession(plan(item('x', ['y']), item('y', ['x'])), new Map(), {}, dispatch, controls), /dependency cycle/)
})

test('rate-limited dispatch is redacted, leaves dependents waiting, and is not retried', async () => {
  const attempts: DispatchMessage[] = []
  const session = createWorkSession(plan(item('x'), item('child', ['x']), item('independent')), new Map(), {}, async message => {
    attempts.push(message)
    if (message.itemId === 'x') {
      throw Object.assign(new Error('provider secret'), { status: 429, url: 'https://secret.invalid', headers: { secret: 'secret' } })
    }
    return { ...output, usage: { inputTokens: 0, outputTokens: 20 } }
  }, controls)
  const [failed, child, independent] = await session.run()
  assert.deepEqual(failed, { itemId: 'x', status: 'failed', error: { category: 'rate_limited', retryable: true }, usage })
  assert.equal(child.status, 'waiting')
  assert.equal(independent.status, 'done')
  assert.deepEqual(independent.usage, { inputTokens: 0, outputTokens: 20 })
  await session.run()
  assert.deepEqual(attempts.map(attempt => attempt.itemId), ['x', 'independent'])
  assert.equal(new Set(attempts.map(attempt => attempt.attemptId)).size, 2)
  assert.ok(attempts.every(attempt => attempt.attemptNumber === 1))
})

test('cancellation aborts the active attempt and suppresses late output', async () => {
  const started = Promise.withResolvers<DispatchMessage>()
  const late = Promise.withResolvers<typeof output>()
  let reviews = 0
  const session = createWorkSession(plan(item('x'), item('y')), new Map(), {}, message => {
    started.resolve(message)
    return late.promise
  }, { ...controls, reviewOutput: async () => { reviews++; return true } })
  const running = session.run()
  const message = await started.promise
  session.cancel()
  assert.equal(message.signal.aborted, true)
  assert.deepEqual((await running).map(result => result.status), ['cancelled', 'cancelled'])
  late.resolve(output)
  assert.deepEqual((await session.run()).map(result => result.status), ['cancelled', 'cancelled'])
  assert.equal(reviews, 0)
})

test('adapter categories and retry policy survive normalization without raw details', async () => {
  const cases = [
    [{ category: 'rate_limited', retryable: false }, { category: 'rate_limited', retryable: false }],
    [{ httpStatus: 401 }, { category: 'auth_failed', retryable: false }],
    [{ httpStatus: 403 }, { category: 'permission_denied', retryable: false }],
    [{ name: 'TimeoutError' }, { category: 'timeout', retryable: true }],
    [{ code: 'ECONNRESET' }, { category: 'network', retryable: true }],
    [{ category: 'unknown_outcome', httpStatus: 500, retryable: true }, { category: 'unknown_outcome', retryable: false }],
  ]
  for (const [error, expected] of cases) {
    const session = createWorkSession(plan(item('x')), new Map(), {}, async () => {
      throw { ...error, message: 'private' }
    }, controls)
    assert.deepEqual((await session.run())[0], { itemId: 'x', status: 'failed', error: expected, usage })
  }
})

test('failed dispatch retains valid reported counts and leaves invalid or missing counts null', async () => {
  for (const [reported, expected] of [
    [{ inputTokens: 17, outputTokens: 0 }, { inputTokens: 17, outputTokens: 0 }],
    [{ inputTokens: -1, outputTokens: 3 }, { inputTokens: null, outputTokens: 3 }],
    [{ outputTokens: '12' }, usage],
    [undefined, usage],
  ]) {
    const session = createWorkSession(plan(item('x')), new Map(), {}, async () => {
      throw { category: 'provider_error', usage: reported }
    }, controls)
    assert.deepEqual((await session.run())[0], {
      itemId: 'x', status: 'failed', error: { category: 'provider_error', retryable: false }, usage: expected,
    })
  }
})

test('optional context requires per-field approval and legacy paths are never forwarded', async () => {
  const context = {
    transcript: 'private',
    selectedFile: { path: 'private-path', excerpt: 'legacy' },
    selection: { text: 'selected', provenance: 'agent-supplied' as const },
    files: [{ refId: 'opaque', mimeType: 'text/plain', byteCount: 4, excerpt: 'file' }],
  }
  const payloads: unknown[] = []
  const dispatch = async ({ user }: DispatchMessage) => {
    payloads.push(JSON.parse(user))
    return output
  }
  const base = {
    brief: { requestId: 'request', files: [{ refId: 'opaque', mimeType: 'text/plain', byteCount: 4 }] },
    requestId: 'request', itemId: 'x', title: 'x', description: 'Work description',
  }
  const [done] = await createWorkSession(plan(item('x')), new Map(), context, dispatch, controls).run()
  assert.deepEqual(done.usage, usage)
  await createWorkSession(plan(item('x')), new Map(), context, dispatch, {
    ...controls,
    approveContext: () => ({ selectedFile: true, selection: true, files: true }),
  }).run()
  assert.deepEqual(payloads, [base, {
    ...base, selectedFile: { excerpt: 'legacy' }, selection: context.selection, files: context.files,
  }])
})

test('eligible items share exact brief bytes and receive only their approved file excerpts', async () => {
  const files = [
    { refId: 'first', mimeType: 'text/plain', byteCount: 9_000, excerpt: 'x'.repeat(9_000) },
    { refId: 'second', mimeType: 'text/plain', byteCount: 6, excerpt: 'secret' },
  ]
  const messages: string[] = []
  const session = createWorkSession(plan(item('x'), item('y')), new Map(), {
    transcript: 'Summarize this.', selection: { text: 'Selected', provenance: 'adapter-read' }, files,
  }, async ({ user }) => { messages.push(user); return output }, {
    ...controls,
    briefDisclosure: { transcript: true, selection: true },
    approveContext: ({ itemId }) => itemId === 'x' ? { files: ['first'] } : {},
  })
  await session.run()
  const prefix = (message: string) => message.slice(0, message.indexOf('},"requestId":') + 1)
  assert.ok(prefix(messages[0]).startsWith('{"brief":'))
  assert.equal(prefix(messages[0]), prefix(messages[1]))
  const [first, second] = messages.map(message => JSON.parse(message))
  assert.deepEqual(first.brief, {
    requestId: 'request',
    instruction: 'Summarize this.',
    selection: { text: 'Selected', provenance: 'adapter-read' },
    files: files.map(({ refId, mimeType, byteCount }) => ({ refId, mimeType, byteCount })),
  })
  assert.deepEqual(first.files, [{ ...files[0], excerpt: 'x'.repeat(8_000) }])
  assert.equal(second.files, undefined)
  assert.equal(second.transcript, undefined)
  assert.equal(second.selection, undefined)
})
