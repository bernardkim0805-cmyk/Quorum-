import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAssignmentPlanner } from '../src/features/algorithm/planner.ts'
import { prepareHostWorkSession, prepareVoiceWorkSession } from '../src/features/environment/voice-session.ts'
import { applyVoicePreferences, planVoiceRequest, readVoiceOSPreferences } from '../src/features/voice/preferences.ts'
import type { UserRequest } from '../src/types.js'

const preferences = { preference: 'balanced', maxParallelAgents: 1, tokenBudget: 200 } as const
const transcript = (text: string) => ({ text, isFinal: true, confidence: 1 })

test('percentages in task text preserve preferences and the original task', async () => {
  const text = 'Refactor until we hit 100% quality on the lint report'
  const request: UserRequest = { id: 'x', text: '', source: 'voice', createdAt: '', preferences }
  for (const instruction of [text, 'Use the lint report to get 100% quality', 'Use 90% efficient caching']) {
    assert.deepEqual(applyVoicePreferences(transcript(instruction), preferences), { status: 'unchanged', preferences })
  }
  await planVoiceRequest(transcript(text), request, [], {
    async createPlan(input) {
      assert.equal(input.text, text)
      assert.equal(input.preferences, preferences)
      return { requestId: input.id, rationale: '', workItems: [] }
    },
  })
})

test('a standalone weight, settings cue, or explicit pair updates the split', () => {
  for (const text of [
    '40% token efficient',
    'Sixty percent on the quality of the project',
    'Use sixty percent quality for this task',
    'Set the split to 60% quality',
    'Make it 60% quality',
    'Refactor the file, with 60% quality and 40% token efficiency',
  ]) {
    const result = applyVoicePreferences(transcript(text), preferences)
    assert.equal(result.status, 'updated', text)
    if (result.status === 'updated') {
      assert.deepEqual(result.preferences.tradeoff, { qualityPercent: 60, tokenEfficiencyPercent: 40 })
    }
  }
  assert.equal(applyVoicePreferences(transcript('Use 60% quality and 50% token efficiency'), preferences).status, 'invalid')
})

test('the planner displays a rounded quality percentage', async () => {
  const result = await planVoiceRequest(
    transcript('Use 29% quality'),
    { id: 'x', text: '', source: 'voice', createdAt: '', preferences },
    [],
    createAssignmentPlanner([], []),
    undefined,
    { quality_percent: 29 },
  )
  assert.equal(result.status, 'planned')
  if (result.status === 'planned') assert.match(result.plan.rationale, /using 29% quality/)
})

test('VoiceOS efficiency commands flow through the supplied algorithm to its assigned agents', async () => {
  for (const [spoken, efficiency] of [['60% efficient', 60], ['Build the report, twenty-three percent efficient', 23]] as const) {
    const text = 'Build the report from these notes.'
    const items = [
      { id: 'publish-draft', title: 'Draft', description: 'Build the report', assignedAgentId: 'writer', estimatedTokens: 30, status: 'queued', dependsOn: ['check-notes'] },
      { id: 'check-notes', title: 'Check notes', description: 'Verify the notes', assignedAgentId: 'reviewer', estimatedTokens: 10, status: 'queued' },
    ] as const
    const dispatched: string[] = []
    const result = await prepareVoiceWorkSession({
      transcript: transcript(spoken),
      toolSettings: { quality_percent: 100 - efficiency, preference: 'balanced' },
      request: { id: 'voice', text, source: 'voice', createdAt: '', preferences },
      agents: [],
      algorithm: {
        async createPlan(request) {
          assert.equal(request.text, text)
          assert.deepEqual(request.preferences.tradeoff, {
            qualityPercent: 100 - efficiency, tokenEfficiencyPercent: efficiency,
          })
          assert.equal(request.preferences.tokenBudget, preferences.tokenBudget)
          return { requestId: request.id, rationale: 'Selected by supplied algorithm', workItems: [...items] }
        },
      },
      context: {},
      controls: { mode: 'workspace', reviewOutput: async () => true },
      async dispatch({ itemId, agentId }) {
        dispatched.push(`${itemId}:${agentId}`)
        return { summary: '', artifact: '' }
      },
    })
    assert.equal(result.status, 'planned')
    if (result.status !== 'planned') continue
    assert.deepEqual(result.plan.workItems, items)
    await result.session.run()
    assert.deepEqual(dispatched, ['check-notes:reviewer', 'publish-draft:writer'])
  }
})

test('voice without tool fields keeps defaults while typed text uses the same host planner slot', async () => {
  const text = 'Use 90% efficient'
  for (const source of ['voice', 'text'] as const) {
    const result = await prepareHostWorkSession({
      request: { id: source, text, source, createdAt: '', preferences },
      agents: [],
      algorithm: {
        async createPlan(request) {
          assert.equal(request.text, text)
          assert.deepEqual(request.preferences.tradeoff,
            source === 'text' ? { qualityPercent: 10, tokenEfficiencyPercent: 90 } : undefined)
          return { requestId: request.id, rationale: 'Placeholder algorithm result', workItems: [] }
        },
      },
      context: {},
      controls: { mode: 'workspace', reviewOutput: async () => true },
      async dispatch() { throw new Error('An empty plan should not dispatch.') },
    })
    assert.equal(result.status, 'planned')
    if (result.status === 'planned') assert.deepEqual(await result.session.run(), [])
  }
  assert.deepEqual(readVoiceOSPreferences({ preference: 'low_tokens' }, preferences), {
    status: 'updated', preferences: { ...preferences, preference: 'low_tokens', tradeoff: undefined },
  })
  assert.equal(readVoiceOSPreferences({ quality_percent: 101 }, preferences).status, 'invalid')
})
