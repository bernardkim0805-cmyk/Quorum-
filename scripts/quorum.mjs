// End-to-end run of the Quorum host with the main-branch stand-ins.
//   npm run quorum -- "your request"            uses the local Ollama model (free, offline)
//   npm run quorum -- "your request" --mock     no model; canned output
// Env: QUORUM_LOCAL_MODEL_URL (default http://127.0.0.1:11434), QUORUM_LOCAL_MODEL (default llama3.2)
import { createQuorumHost } from '../src/integration/host.ts'
import { createLocalModelDispatch, createSingleStepPlanner } from '../src/integration/fallback.ts'
import { createGuardedSessionFactory } from '../src/integration/work-session.ts'

const args = process.argv.slice(2)
const mock = args.includes('--mock')
const text = args.filter((a) => a !== '--mock').join(' ').trim() || 'Explain in two sentences what an AI agent orchestrator does.'
const model = process.env.QUORUM_LOCAL_MODEL ?? 'llama3.2'

const dispatch = mock
  ? async (m) => ({ summary: `Mock result for ${m.itemId}.`, artifact: 'Mock artifact.', usage: { inputTokens: null, outputTokens: null } })
  : createLocalModelDispatch({ baseUrl: process.env.QUORUM_LOCAL_MODEL_URL ?? 'http://127.0.0.1:11434', model })

const started = Date.now()
const view = {
  renderRequest: (r) => console.log(`Request: ${r.text}`),
  renderPlan: (p) => {
    console.log(`Plan: ${p.workItems.map((i) => `${i.title} → ${i.assignedAgentId} [${i.status}]`).join('; ')}`)
    if (p.tradeoff) {
      console.log(`Weights: ${p.tradeoff.qualityPercent}% quality / ${p.tradeoff.tokenEfficiencyPercent}% efficiency`)
    }
  },
  renderError: (e) => console.error(`Error: ${e.message}`),
  renderItemStatus: (_r, item, status) => console.log(`  ${item}: ${status}`),
  renderResults: (_r, results) => {
    for (const r of results) {
      if (r.output) console.log(`\n${r.output.artifact}\n`)
      if (r.error) console.log(`  failed: ${r.error.category}${r.error.retryable ? ' (retryable)' : ''}`)
      const { inputTokens: i, outputTokens: o } = r.usage
      console.log(`Tokens: ${i ?? 'unknown'} in / ${o ?? 'unknown'} out · ${Date.now() - started} ms`)
    }
  },
}

const host = createQuorumHost({
  planner: createSingleStepPlanner(),
  agents: async () => [{ id: mock ? 'mock-agent' : `ollama-${model}`, name: mock ? 'Mock agent' : `Local ${model}`, capabilities: ['general'], status: 'connected' }],
  sessions: createGuardedSessionFactory({
    mode: 'workspace',
    briefDisclosure: { transcript: true },
    // Development output goes to this terminal only.
    reviewOutput: async () => true,
  }),
  dispatch,
  view,
})

const request = {
  id: `cli-${Date.now()}`,
  text,
  source: 'text',
  createdAt: new Date().toISOString(),
  preferences: { preference: 'balanced', maxParallelAgents: 1 },
}
process.on('SIGINT', () => host.cancel(request.id))
const run = await host.submit({ request })
if (run.status !== 'completed' || run.results.some(result => result.status !== 'done')) {
  console.error(`Run ${run.status}${run.error ? `: ${run.error}` : ''}`)
  process.exitCode = 1
}
