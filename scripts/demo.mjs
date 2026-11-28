import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { createAssignmentPlanner } from '../src/features/algorithm/planner.ts'
import { prepareHostWorkSession } from '../src/features/environment/voice-session.ts'

const steps = [
  { id: 'setup', capability: 'setup', title: 'Scaffold the grade calculator', description: 'Draft an input/output contract.', dependsOn: [] },
  { id: 'implementation', capability: 'code', title: 'Implement the weighted grade', description: 'Calculate a grade from scores and weights.', dependsOn: ['setup'] },
  { id: 'review', capability: 'review', title: 'Review the example', description: 'Check a representative weighted grade.', dependsOn: ['implementation'] },
]
const agents = [
  { id: 'setup-agent', name: 'Setup agent', capabilities: ['setup'], status: 'connected' },
  { id: 'efficient-agent', name: 'Efficient coding agent', capabilities: ['code'], status: 'connected' },
  { id: 'quality-agent', name: 'Quality coding agent', capabilities: ['code'], status: 'connected' },
  { id: 'review-agent', name: 'Review agent', capabilities: ['review'], status: 'connected' },
]
const profiles = [
  { agentId: 'setup-agent', quality: 80, estimatedTokens: 100 },
  { agentId: 'efficient-agent', quality: 65, estimatedTokens: 180 },
  { agentId: 'quality-agent', quality: 100, estimatedTokens: 320 },
  { agentId: 'review-agent', quality: 85, estimatedTokens: 120 },
]
const support = { workKind: 'support', assignmentPolicy: 'implementation-allowed' }
const policies = new Map([
  ['setup', support],
  ['review', support],
  ['implementation', {
    workKind: 'assessed',
    assignmentPolicy: 'implementation-allowed',
    quiz: {
      question: 'What should you divide the weighted score sum by?',
      options: [
        { id: 'a', text: 'The number of scores' },
        { id: 'b', text: 'The sum of the weights' },
        { id: 'c', text: 'The largest score' },
      ],
      correctOptionId: 'b',
      hint: 'Doubling all weights should leave the grade unchanged.',
    },
  }],
])

const efficientCode = `export function weightedGrade(entries) {
  const weight = entries.reduce((sum, entry) => sum + entry.weight, 0)
  if (weight <= 0) throw new Error('Total weight must be positive')
  return entries.reduce((sum, entry) => sum + entry.score * entry.weight, 0) / weight
}`
const qualityCode = `export function weightedGrade(entries) {
  for (const { score, weight } of entries) {
    if (!Number.isFinite(score) || score < 0 || score > 100 || !Number.isFinite(weight) || weight < 0) {
      throw new Error('Invalid score or weight')
    }
  }
${efficientCode.split('\n').slice(1).join('\n')}`

let gradeArtifact
async function dispatch({ itemId, agentId }) {
  switch (itemId) {
    case 'setup':
      return { summary: 'Defined the grade input and output.', artifact: 'Input: [{ score, weight }]. Output: one weighted grade.' }
    case 'implementation':
      gradeArtifact = agentId === 'quality-agent' ? qualityCode : efficientCode
      return { summary: 'Produced the weighted grade function.', artifact: gradeArtifact }
    case 'review': {
      // This import runs the demo's built-in source only.
      const { weightedGrade } = await import(`data:text/javascript,${encodeURIComponent(gradeArtifact)}`)
      const result = weightedGrade([{ score: 80, weight: 1 }, { score: 100, weight: 3 }])
      if (result !== 95) throw new Error(`Expected 95, received ${result}.`)
      return { summary: 'Verified a weighted grade of 95.', artifact: 'PASS: scores 80 and 100 at weights 1 and 3.' }
    }
    default:
      throw new Error(`Unknown demo item: ${itemId}.`)
  }
}

const [spokenText, answer] = process.argv.slice(2)
const text = spokenText ?? 'Help me build the grade calculator. 60% quality and 40% token efficiency.'
try {
  const result = await prepareHostWorkSession({
    request: {
      id: 'grade-demo', text, source: 'text', createdAt: new Date().toISOString(),
      preferences: { preference: 'balanced', maxParallelAgents: 1, tokenBudget: 600 },
    },
    agents,
    algorithm: createAssignmentPlanner(steps, profiles),
    resolvePolicies: () => policies,
    context: {
      selectedFile: { path: 'assignment.md', excerpt: 'Calculate a weighted grade from scores and weights.' },
    },
    dispatch,
    controls: {
      // Demo-only approval for synthetic inputs and known local fixtures.
      briefDisclosure: { transcript: true },
      approveContext: () => ({ selectedFile: true, upstreamSummaries: true }),
      reviewOutput: async () => true,
    },
  })
  if (result.status !== 'planned') throw new Error(result.message ?? 'Waiting for a final transcript.')
  console.log('Demo instruction:', text)
  console.log(result.plan.rationale)
  if (result.plan.tradeoff) {
    const { qualityPercent, tokenEfficiencyPercent } = result.plan.tradeoff
    console.log(`Weights: ${qualityPercent}% quality / ${tokenEfficiencyPercent}% efficiency`)
  }
  for (const item of result.plan.workItems) console.log(`  ${item.title} → ${item.assignedAgentId}`)
  const { session } = result
  const first = await session.run()
  const locked = first.find(item => item.status === 'locked')
  for (const item of first) console.log(`${item.itemId}: ${item.status}`, item.output?.artifact ?? '')
  if (locked) {
    console.log(locked.quiz.hint, '\n' + locked.quiz.question)
    for (const option of locked.quiz.options) console.log(`  ${option.id}. ${option.text}`)
    let selected = answer
    if (selected === undefined) {
      const terminal = createInterface({ input: stdin, output: stdout })
      try {
        selected = await terminal.question('Choose an answer [a/b/c]: ')
      } finally {
        terminal.close()
      }
    }
    if (session.answerQuiz(locked.itemId, selected.trim().toLowerCase())) {
      const released = await session.run()
      for (const item of released.filter(item => item.itemId !== 'setup')) {
        console.log(`${item.itemId}: ${item.status}`, item.output?.artifact ?? '')
      }
    } else {
      console.log('The implementation stays locked.')
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
