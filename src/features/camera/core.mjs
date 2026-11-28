import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import { normalizeOutput } from './output.mjs'
import { validateSpeech, SPEECH_LIMITS } from './speech.mjs'

export const LIMITS = Object.freeze({ intervalMs: 5000, durationMs: 300000, calls: 60, sessionUsd: 0.5, totalUsd: process.env.QUORUM_CAMERA_PREVIEW === '1' ? 0.75 : 1, reserveUsd: 0.05, outputTokens: 1024, maxFrames: 12, windowMs: 30000, sampleMs: 500, bufferFrames: 60, bufferBytes: 6000000 })
export class CameraError extends Error { constructor(code, status = 400) { super(code); this.code = code; this.status = status } }
export function validateInput(input) {
  if (!input || typeof input.goal !== 'string' || !input.goal.trim() || input.goal.length > 1000 || typeof input.history !== 'string' || input.history.length > 2000) throw new CameraError('invalid_context')
  if (input.mode !== 'workspace') throw new CameraError('learning_camera_blocked', 403)
  if (!Array.isArray(input.frames) || input.frames.length < 1 || input.frames.length > LIMITS.maxFrames) throw new CameraError('invalid_frames')
  let previous = -Infinity, first = null
  for (const f of input.frames) {
    if (!f || typeof f.timestamp !== 'string' || !Number.isFinite(Date.parse(f.timestamp)) || typeof f.data !== 'string' || f.data.length > 200000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(f.data)) throw new CameraError('invalid_frame')
    const b = Buffer.from(f.data.split(',')[1], 'base64')
    let size = null
    if (b[0] !== 255 || b[1] !== 216) throw new CameraError('invalid_image')
    for (let p = 2; p + 8 < b.length;) {
      if (b[p] !== 255) break
      const marker = b[p + 1], n = b.readUInt16BE(p + 2)
      if ([192,193,194].includes(marker)) { size = [b.readUInt16BE(p + 7), b.readUInt16BE(p + 5)]; break }
      if (n < 2) break
      p += n + 2
    }
    if (!size || size.some(n => n < 1 || n > 512)) throw new CameraError('image_dimensions_exceeded')
    const time = Date.parse(f.timestamp)
    if (time < previous) throw new CameraError('unordered_frames')
    first ??= time; previous = time
  }
  if (previous - first > LIMITS.windowMs) throw new CameraError('evidence_window_exceeded')
  return input
}

/** One controller per local server. Reservations survive failure/restart; private data never enters the ledger. */
export function createVisionService({ executor, transcriber, ledgerPath, now = Date.now, learning = false }) {
  if (!executor?.id || typeof executor.analyze !== 'function') throw new CameraError('executor_missing', 503)
  const reservation = executor.billing === 'local' ? 0 : LIMITS.reserveUsd
  const sessions = new Map()
  let active = false, lastDispatch = -Infinity, lastSpeech = -Infinity
  let ledger = { reservedOrSpentUsd: 0 }
  try { ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')); if (!Number.isFinite(ledger.reservedOrSpentUsd) || ledger.reservedOrSpentUsd < 0) throw Error() }
  catch (e) { if (e.code !== 'ENOENT') throw new CameraError('budget_ledger_invalid', 503) }
  function save() { mkdirSync(dirname(ledgerPath), { recursive: true }); writeFileSync(ledgerPath + '.tmp', JSON.stringify(ledger), { mode: 0o600 }); renameSync(ledgerPath + '.tmp', ledgerPath) }
  function start({ consent, mode, scope = 'single', observationConsent = false }) {
    if (learning || mode !== 'workspace') throw new CameraError('learning_camera_blocked', 403)
    if (consent !== true) throw new CameraError('analysis_consent_required', 403)
    if (!['single', 'observation'].includes(scope)) throw new CameraError('invalid_scope')
    if (scope === 'observation' && observationConsent !== true) throw new CameraError('observation_consent_required', 403)
    for (const [id, s] of sessions) if (!s.busy && now() - s.started >= LIMITS.durationMs) sessions.delete(id)
    if (sessions.size >= 32) throw new CameraError('session_limit', 429)
    const id = randomUUID()
    sessions.set(id, { scope, paused: false, started: now(), last: -Infinity, calls: 0, spent: 0, busy: false, controller: null, revision: 0, question: null, latest: null, answers: new Map() })
    return { id, scope, limits: LIMITS }
  }
  function stop(id) { const s = sessions.get(id); s?.controller?.abort(); sessions.delete(id) }
  function current(id) {
    if (learning) throw new CameraError('learning_camera_blocked', 403)
    const s = sessions.get(id)
    if (!s) throw new CameraError('session_expired', 403)
    if (now() - s.started >= LIMITS.durationMs) { stop(id); throw new CameraError('session_expired', 403) }
    return s
  }
  function question(id, { text, source = 'ui' }) {
    const s = current(id)
    if (typeof text !== 'string' || !text.trim() || text.length > 1000 || !['ui','voiceos'].includes(source)) throw new CameraError('invalid_question')
    s.revision++; s.question = { id: randomUUID(), text: text.trim(), source, occurredAt: new Date(now()).toISOString() }
    return { questionId: s.question.id, status: 'pending' }
  }
  function interrupt(id) {
    const s = current(id); s.paused = true; s.revision++; s.question = null; s.controller?.abort()
    return { paused: true }
  }
  function resume(id) { const s = current(id); s.paused = false; return { resumed: true } }
  function latest(id, questionId) {
    const s = current(id), result = questionId ? s.answers.get(questionId) : s.latest
    return result && (!questionId || result.questionId === questionId) ? { status: 'ready', result } : { status: 'pending', result: null }
  }
  async function transcribe(id, raw) {
    const s=current(id)
    if(!transcriber)throw new CameraError('transcription_unavailable',503)
    let audio
    try{audio=validateSpeech(raw)}catch(e){throw new CameraError(e.message==='no_speech_detected'?'no_speech_detected':'invalid_audio')}
    if(active||s.busy||now()-lastSpeech<LIMITS.intervalMs)throw new CameraError('rate_limit',429)
    const reserve=SPEECH_LIMITS.reserveUsd
    if(s.calls>=LIMITS.calls||s.spent+reserve>LIMITS.sessionUsd+1e-9||ledger.reservedOrSpentUsd+reserve>LIMITS.totalUsd+1e-9)throw new CameraError('budget_limit',429)
    active=true;s.busy=true;lastSpeech=now();s.calls++;s.spent+=reserve;ledger.reservedOrSpentUsd+=reserve
    const controller=new AbortController();s.controller=controller;const timer=setTimeout(()=>controller.abort(),25000)
    try{
      save()
      const reply=await transcriber.transcribe(audio,controller.signal),cost=reply?.cost
      if(typeof reply?.text!=='string'||!reply.text.trim()||reply.text.length>1000||cost?.provenance!=='list_price_estimate'||!Number.isFinite(cost.usd)||cost.usd<0||cost.usd>reserve)throw new CameraError('invalid_response',502)
      s.spent+=cost.usd-reserve;ledger.reservedOrSpentUsd+=cost.usd-reserve;save()
      if(controller.signal.aborted||!sessions.has(id))throw new CameraError('cancelled',409)
      return {text:reply.text,metrics:{calls:s.calls,sessionUsd:s.spent,totalUsd:ledger.reservedOrSpentUsd,costUsd:cost.usd,costProvenance:cost.provenance,pricingVersion:cost.pricingVersion}}
    }catch(e){if(controller.signal.aborted)throw new CameraError('cancelled_or_timeout',502);if(e instanceof CameraError)throw e;throw new CameraError('transcription_unavailable',502)}
    finally{audio.bytes.fill(0);clearTimeout(timer);active=false;s.busy=false;s.controller=null}
  }
  async function analyze(id, raw) {
    if (learning) throw new CameraError('learning_camera_blocked', 403)
    const input = validateInput(raw), s = current(id)
    if (s.paused && !(raw.answerQuestion === true && s.question)) throw new CameraError('observation_paused', 403)
    if (input.frames.length > 1 && s.scope !== 'observation') throw new CameraError('observation_consent_required', 403)
    if (now() - s.started >= LIMITS.durationMs) { stop(id); throw new CameraError('session_expired', 403) }
    if (active || s.busy || now() - lastDispatch < LIMITS.intervalMs || now() - s.last < LIMITS.intervalMs) throw new CameraError('rate_limit', 429)
    if (s.calls >= LIMITS.calls || s.spent + reservation > LIMITS.sessionUsd + 1e-9 || ledger.reservedOrSpentUsd + reservation > LIMITS.totalUsd + 1e-9) throw new CameraError('budget_limit', 429)
    active = true; lastDispatch = now(); s.busy = true; s.calls++; s.last = now(); s.spent += reservation; ledger.reservedOrSpentUsd += reservation
    const controller = new AbortController(); s.controller = controller
    const timer = setTimeout(() => controller.abort(), 25000)
    const started = performance.now()
    const revision = s.revision, pendingQuestion = s.question
    try {
      if (reservation) save()
      const reply = await executor.analyze({ goal: input.goal, history: input.history, frames: input.frames, question: pendingQuestion }, controller.signal)
      const u = reply?.usage, c = reply?.cost
      if (!c || !['actual', 'list_price_estimate', 'unknown', 'local'].includes(c.provenance) || !(c.usd === null || typeof c.usd === 'number' && Number.isFinite(c.usd) && c.usd >= 0)) throw new CameraError('invalid_response', 502)
      if (executor.billing === 'local' && (c.provenance !== 'local' || c.usd !== null)) throw new CameraError('invalid_response', 502)
      const cost = c.usd
      const settled = c.provenance === 'local' ? 0 : cost
      if (settled !== null) { s.spent += settled - reservation; if (reservation || settled) { ledger.reservedOrSpentUsd += settled - reservation; save() } }
      if (controller.signal.aborted || !sessions.has(id)) throw new CameraError('cancelled', 409)
      const text = reply?.text
      if (typeof text !== 'string' || !text.trim() || text.length > 20000) throw new CameraError('invalid_response', 502)
      let presentation
      try { presentation = reply.presentation ? normalizeOutput(reply.presentation) : { kind: pendingQuestion ? 'answer' : 'update', text: text.slice(0,1400), spokenSummary: '', uncertainty: '', memory: text.slice(-2000), artifactBrief: '' } } catch { throw new CameraError('invalid_response',502) }
      if (presentation.kind === 'artifact_request' && !pendingQuestion) presentation = { ...presentation, kind: 'question', artifactBrief: '', text: 'Ask for a document when you are ready, and supply the complete source material in Quorum.' }
      const stale = revision !== s.revision
      const result = { eventId: randomUUID(), sessionId: id, executorId: executor.id, scope: s.scope, occurredAt: new Date(now()).toISOString(), questionId: pendingQuestion?.id ?? null, stale, observations: presentation.text, presentation, artifactRequest: !stale && pendingQuestion && presentation.kind === 'artifact_request' ? { questionId: pendingQuestion.id, userRequest: pendingQuestion.text, brief: presentation.artifactBrief, requiresHostReview: true } : null, evidence: input.frames.map(({ timestamp }) => ({ timestamp })), uncertainty: 'Video is sampled. Fast or obscured actions may be missed; suggestions are model interpretations, not verified mistakes.', metrics: { calls: s.calls, sessionUsd: s.spent, totalUsd: ledger.reservedOrSpentUsd, costUsd: cost, costProvenance: c.provenance, pricingVersion: c.pricingVersion, latencyMs: Math.round(performance.now() - started), framesSent: input.frames.length, evidenceWindowMs: Date.parse(input.frames.at(-1).timestamp) - Date.parse(input.frames[0].timestamp), bytesSent: input.frames.reduce((n, f) => n + Buffer.byteLength(f.data), 0), inputTokens: u?.inputTokens ?? null, outputTokens: u?.outputTokens ?? null } }
      if (!stale) {
        s.latest = result
        if (pendingQuestion && s.question?.id === pendingQuestion.id) {
          s.answers.set(pendingQuestion.id, result); if (s.answers.size > 10) s.answers.delete(s.answers.keys().next().value)
          s.question = null
        }
      }
      return result
    } catch (e) { if (controller.signal.aborted) throw new CameraError('cancelled_or_timeout', 502); if (e instanceof CameraError) throw e; throw new CameraError('provider_unavailable', 502) }
    finally { clearTimeout(timer); active = false; s.busy = false; s.controller = null }
  }
  return { start, stop, analyze, transcribe, question, interrupt, resume, latest, usage: () => ({ totalUsd: ledger.reservedOrSpentUsd }) }
}
