// Desktop-only backend. Never import this module into a client component.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import OpenAI from 'openai'
import { GoogleGenAI } from '@google/genai'
import Anthropic from '@anthropic-ai/sdk'
import { withCameraPreviewBudget } from './camera-preview-budget.mjs'
import { prepareTask, executeTask, toOrchestrationPlan, WEIGHT_PRESETS, createDispatchAdapter } from '../../../../../engine/dist/index.js'
import type { PreparedTask, ConnectedAgent, EngineEvent } from '../../../../../engine/dist/index.js'

type Connection = { agentId: string; provider: 'claude' | 'codex' | 'custom-api' | 'local-model'; mode: 'api-key' | 'local-model'; model: string; apiKey?: string }
type Run = { prepared?: PreparedTask; abort: AbortController; events: EngineEvent[]; emit?: (message: unknown) => void; started: number; running: boolean }
const runs = new Map<string, Run>()
const dataDirectory = () => {
  const dir = process.env.QUORUM_DESKTOP_DATA_DIR
  if (!dir) throw new Error('Desktop runtime is not available.')
  return dir
}
async function connections(): Promise<Connection[]> {
  try { return JSON.parse(await readFile(path.join(dataDirectory(), 'connections.json'), 'utf8')) }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw e }
}
const publicConnection = (c: Connection) => ({ agentId: c.agentId, provider: c.provider, mode: c.mode, model: c.model, planConfirmed: true, registeredAt: new Date().toISOString() })
export async function listConnections() { return (await connections()).map(publicConnection) }

export async function connect(input: { key?: string; mode?: string; model?: string; apiKey?: string; consent?: boolean }) {
  if (input.mode !== 'api-key' && input.mode !== 'local-model') throw new Error('CLI execution is not enabled in this build. Connect an API or local Ollama model.')
  let item: Connection
  if (input.mode === 'local-model') {
    const model = input.model?.trim()
    if (!model || model.length > 200) throw new Error('Choose an installed Ollama model.')
    const response = await fetch('http://127.0.0.1:11434/api/show', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }), signal: AbortSignal.timeout(5000), redirect: 'error' })
    if (!response.ok) throw new Error('That model is not available in local Ollama.')
    const metadata = await response.json()
    if (metadata.remote_host || metadata.remote_model || /:cloud$/.test(model)) throw new Error('Choose a local model rather than a cloud-backed model.')
    item = { agentId: 'local-' + model.toLowerCase().replace(/[^a-z0-9-]/g, '-'), provider: 'local-model', mode: 'local-model', model }
  } else {
    if (!input.consent || !input.apiKey || input.apiKey.length < 20 || input.apiKey.length > 2000) throw new Error('Provide a valid key and acknowledge API usage.')
    const choices = { gpt: 'codex', codex: 'codex', gemini: 'custom-api', claude: 'claude' } as const
    const choice = choices[input.key as keyof typeof choices]
    if (!choice) throw new Error('Unsupported API connection.')
    const model = input.model?.trim()
    if (!model) throw new Error('Choose an installed or provider model name.')
    if (model.length > 200) throw new Error('Model name is too long.')
    item = { agentId: input.key!, provider: choice, mode: 'api-key', model, apiKey: input.apiKey }
  }
  const next = (await connections()).filter((c) => c.agentId !== item.agentId)
  next.push(item)
  await mkdir(dataDirectory(), { recursive: true, mode: 0o700 })
  const file = path.join(dataDirectory(), 'connections.json')
  const temporary = file + '.' + randomUUID()
  await writeFile(temporary, JSON.stringify(next), { mode: 0o600 })
  await rename(temporary, file)
  return publicConnection(item)
}

function dispatchFor(records: Connection[]) {
  return async (message: { agentId: string; system: string; user: string; signal: AbortSignal }) => {
    const c = records.find((r) => r.agentId === message.agentId)
    if (!c) throw new Error('Connection unavailable')
    if (process.env.NODE_ENV === 'development' && process.env.QUORUM_CAMERA_PREVIEW === '1' && (c.mode !== 'api-key' || c.provider !== 'codex' || c.model !== 'gpt-6.1-terra')) throw new Error('Camera preview supports only its budgeted OpenAI model.')
    if (c.mode === 'local-model') {
      const response = await fetch('http://127.0.0.1:11434/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: c.model, stream: false, options: { num_predict: 4096 }, messages: [{ role: 'system', content: message.system }, { role: 'user', content: message.user }] }), signal: AbortSignal.any([message.signal, AbortSignal.timeout(120000)]), redirect: 'error' })
      if (!response.ok) throw new Error('Local model request failed')
      const result = await response.json()
      return { artifact: String(result.message?.content ?? ''), summary: 'Local model response', usage: { inputTokens: result.prompt_eval_count ?? null, outputTokens: result.eval_count ?? null } }
    }
    if (c.provider === 'claude') {
      const result = await new Anthropic({ apiKey: c.apiKey, maxRetries: 0 }).messages.create({ model: c.model, max_tokens: 4096, system: message.system, messages: [{ role: 'user', content: message.user }] }, { signal: message.signal })
      return { artifact: result.content.filter((p) => p.type === 'text').map((p) => p.text).join('\n'), summary: 'Claude response', usage: { inputTokens: result.usage.input_tokens, outputTokens: result.usage.output_tokens } }
    }
    if (c.agentId === 'gemini') {
      const result = await new GoogleGenAI({ apiKey: c.apiKey }).models.generateContent({ model: c.model, contents: message.user, config: { systemInstruction: message.system, abortSignal: message.signal, maxOutputTokens: 4096 } })
      return { artifact: result.text ?? '', summary: 'Gemini response', usage: { inputTokens: result.usageMetadata?.promptTokenCount ?? null, outputTokens: result.usageMetadata?.candidatesTokenCount === undefined ? null : result.usageMetadata.candidatesTokenCount + (result.usageMetadata.thoughtsTokenCount ?? 0) } }
    }
    const dispatch = async () => {
      const result = await new OpenAI({ apiKey: c.apiKey, maxRetries: 0 }).chat.completions.create({ model: c.model, max_completion_tokens: 4096, messages: [{ role: 'system', content: message.system }, { role: 'user', content: message.user }] }, { signal: message.signal })
      return { artifact: result.choices[0]?.message?.content ?? '', summary: 'OpenAI response', usage: { inputTokens: result.usage?.prompt_tokens ?? null, outputTokens: result.usage?.completion_tokens ?? null } }
    }
    return process.env.NODE_ENV === 'development' && process.env.QUORUM_CAMERA_PREVIEW === '1' ? withCameraPreviewBudget(dataDirectory(),c.model,message.system,message.user,dispatch) : dispatch()
  }
}

export async function prepare(input: { id?: string; text?: string; preferences?: { preference?: string; maxParallelAgents?: number; tradeoff?: { qualityPercent: number; tokenEfficiencyPercent: number } } }) {
  const text = input.text?.trim()
  if (!text || text.length > 20000) throw new Error('Enter a request of up to 20,000 characters.')
  for (const [id, run] of runs) if (!run.running && Date.now() - run.started > 30 * 60_000) runs.delete(id)
  if (runs.size >= 32) throw new Error('Too many open runs. Restart Quorum to clear finished plans.')
  const records = await connections()
  if (!records.length) throw new Error('Connect an API or an installed Ollama model first.')
  const requestId = input.id || randomUUID()
  if (runs.has(requestId)) throw new Error('This request already exists.')
  const abort = new AbortController()
  const run: Run = { abort, events: [], started: Date.now(), running: false }
  const agents: ConnectedAgent[] = records.map((c) => ({ agentId: c.agentId, provider: c.provider, mode: c.mode, modelId: c.model, enabled: true, available: true }))
  const preference = input.preferences?.preference
  let weights = preference === 'quality' ? WEIGHT_PRESETS.best : preference === 'balanced' ? WEIGHT_PRESETS.balanced : WEIGHT_PRESETS.cheap
  const tradeoff = input.preferences?.tradeoff
  if (tradeoff) {
    if (!Number.isFinite(tradeoff.qualityPercent) || !Number.isFinite(tradeoff.tokenEfficiencyPercent) || tradeoff.qualityPercent < 0 || tradeoff.tokenEfficiencyPercent < 0 || Math.abs(tradeoff.qualityPercent + tradeoff.tokenEfficiencyPercent - 100) > 0.01) throw new Error('Invalid preference weights.')
    weights = { quality: tradeoff.qualityPercent / 100, cost: tradeoff.tokenEfficiencyPercent / 100, speed: 0 }
  }
  runs.set(requestId, run)
  const dispatch = dispatchFor(records)
  try {
    run.prepared = await prepareTask(text, weights, { requestId, maxParallelAgents: input.preferences?.maxParallelAgents, agents, adapters: { api: createDispatchAdapter('api', dispatch, 'read-only'), local: createDispatchAdapter('local', dispatch, 'read-only') }, signal: abort.signal, compareSingleCall: false, observer: { emit(event) { run.events.push(event); run.emit?.({ event }) } } })
    const plan = toOrchestrationPlan(run.prepared)
    const planningTokens = run.events.reduce((sum, e) => sum + (e.kind === 'attempt' ? (e.inputTokens ?? 0) + (e.outputTokens ?? 0) : 0), 0)
    const steps = Object.fromEntries(run.prepared.steps.map((s) => [s.id, { stepType: s.type, difficulty: s.difficulty, wave: 0, estCostUsd: 0 }]))
    return { plan, steps, planningTokens }
  } catch (error) { runs.delete(requestId); throw error }
}

export function cancelRun(id: string) { const run = runs.get(id); if (run) run.abort.abort(); return { cancelled: !!run } }
export function executeRun(id: string) {
  const run = runs.get(id)
  if (!run?.prepared || run.running) throw new Error('The plan is missing or already started.')
  run.running = true
  const prepared = run.prepared
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      const send = (message: unknown) => { try { controller.enqueue(encoder.encode(JSON.stringify(message) + '\n')) } catch { run.abort.abort() } }
      run.emit = send
      void executeTask(prepared, { approved: true }).then(async (result) => {
        // Store only the approved deliverable/receipt locally, never credentials or captures.
        await mkdir(path.join(dataDirectory(), 'runs'), { recursive: true, mode: 0o700 })
        await writeFile(path.join(dataDirectory(), 'runs', result.runId + '.json'), JSON.stringify(result), { mode: 0o600 })
        send({ result })
      }).catch(() => send({ error: 'Execution stopped. Check the connection and try a new plan.' })).finally(() => { run.emit = undefined; runs.delete(id); try { controller.close() } catch {} })
    },
    cancel() { run.abort.abort() },
  })
}

