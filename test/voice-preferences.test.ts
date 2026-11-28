import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAssignmentPlanner } from '../src/features/algorithm/planner.ts'
import { applyVoicePreferences, planVoiceRequest } from '../src/features/voice/preferences.ts'
import type { UserRequest } from '../src/types.js'

const preferences = { preference: 'balanced', maxParallelAgents: 1, tokenBudget: 200 } as const
const transcript = (text: string) => ({ text, isFinal: true, confidence: 1 })

test('percentages in task text preserve preferences and the original task', async () => {
  const text = 'Refactor until we hit 100% quality on the lint report'
  const request: UserRequest = { id: 'x', text: '', source: 'voice', createdAt: '', preferences }
  for (const instruction of [text, 'Use the lint report to get 100% quality']) {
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
  )
  assert.equal(result.status, 'planned')
  if (result.status === 'planned') assert.match(result.plan.rationale, /using 29% quality/)
})
