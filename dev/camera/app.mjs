import { createBrowserCamera } from './browser.mjs'
import { createGestureGate } from './gestures.mjs'
import { createObservationLoop } from './observation.mjs'
import { createOutputGate, toVoiceOSResult } from './output.mjs'
const $ = id => document.getElementById(id)
const asset = path => new URL(path, document.baseURI).href
const config = await fetch(asset('config')).then(r => r.json())
if (window.parent && window.parent !== window) { document.body.dataset.embedded = 'true'; $('mic').hidden = false }
$('allowance').textContent = '5 minutes · 60 calls · $0.50/session · $' + config.limits.totalUsd + ' cumulative camera allowance.'
const camera = createBrowserCamera($('preview')), outputGate = createOutputGate()
let enabled = false, session = null, busy = false, starting = false, asking = false, generation = 0, history = '', uploaded = null, pendingQuestion = null, recognizer = null, lastVideoTime = -1, gesturesReady = false, cancellation = Promise.resolve(), lastState = '', captionsEnabled = true
const artifactEvents = new Set()
function status(text) { $('status').textContent = text }
function event(name, detail) {
  window.dispatchEvent(new CustomEvent(name, { detail }))
  if (window.parent && window.parent !== window && ['quorum:camera-state','quorum:artifact-request','quorum:caption','quorum:output-cleared','quorum:user-question','quorum:mic-request','quorum:audio-state'].includes(name)) window.parent.postMessage({type:'quorum-camera',name,detail},window.location.origin)
}
async function post(path, data) {
  const res = await fetch(asset(path.slice(1)), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Quorum-Token': config.csrf }, body: JSON.stringify(data) })
  const body = await res.json(); if (!res.ok) throw Error(body.error || 'request_failed'); return body
}
function cancelSpeech() { window.speechSynthesis?.cancel() }
function speakAnswer(result) {
  if (!$('speak').checked || !result.questionId || !['answer','question'].includes(result.presentation?.kind) || !result.presentation.spokenSummary) return
  const synth = window.speechSynthesis, voice = synth?.getVoices().find(v => v.localService === true && v.lang.startsWith('en'))
  if (!voice || !window.SpeechSynthesisUtterance) { $('speechStatus').textContent = 'No local English voice available. Read the answer here or use VoiceOS read-aloud.'; return }
  synth.cancel(); const utterance = new window.SpeechSynthesisUtterance(result.presentation.spokenSummary); utterance.voice = voice; synth.speak(utterance)
}
function syncButtons() {
  const state = observation.state(), active = state.running || state.paused, unavailable = !config.configured || config.learning
  $('observe').disabled = unavailable || active || busy || starting || !enabled
  $('analyze').disabled = unavailable || active || busy || starting
  $('pause').disabled = !state.running || starting
  $('resume').disabled = !state.paused || busy || state.analysisBusy || starting || !enabled
  $('stop').disabled = !session && !active && !starting
  $('ask').disabled = unavailable || asking || starting || (!state.running && busy) || (state.paused && observation.snapshot().length === 0)
  $('open').disabled = enabled
  $('observationState').textContent = state.running ? 'OBSERVING · automatic analysis enabled' : state.paused ? (observation.snapshot().length ? 'PAUSED · preview stays live; no new frames retained or sent automatically. Paused evidence expires within 30 seconds.' : 'PAUSED · visual evidence expired. Resume to capture again.') : 'Observation off · preview and gestures stay local'
  const next = JSON.stringify({ camera: enabled ? 'preview' : 'off', observation: state.running ? 'observing' : state.paused ? 'paused' : 'off', busy })
  if (next !== lastState) { lastState = next; event('quorum:camera-state', JSON.parse(next)) }
}
function report(e) {
  const messages = { rate_limit:'Please wait at least five seconds between analyses.', invalid_question:'Enter a question of up to 1,000 characters.', session_expired:'The session ended. Start a new one to continue.', budget_limit:'Camera budget reached. No further paid calls will run.', paused_evidence_expired:'Paused evidence expired. Resume observation to capture again.' }
  status(messages[e.message] || e.message || 'Operation failed')
}
async function cancelBackend(reason = 'stopped') {
  generation++; const old = session; session = null; history = ''; pendingQuestion = null; artifactEvents.clear(); cancelSpeech()
  $('questionStatus').textContent = ''
  status(reason === 'duration_limit' ? 'Five-minute session ended. Visual context cleared.' : enabled ? 'Observation stopped. Visual context cleared; preview stays local.' : 'Camera off. Visual context cleared.')
  syncButtons()
  if (old) await post('/stop', { id: old }).catch(() => {})
}
function stopAll(reason = 'stopped') { if (observation.stop(reason)) return cancellation; return cancelBackend(reason) }
function clearOutput() { outputGate.clear(); $('feed').textContent = 'Output cleared. New useful updates will appear here.'; $('captionOverlay').textContent = ''; $('captionOverlay').hidden = true; cancelSpeech(); event('quorum:output-cleared',null) }
async function stopCamera() {
  camera.stop(); enabled = false; uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true; $('upload').value = ''; outputGate.reset()
  $('feed').textContent = 'Camera off. Visual context cleared.'; $('metrics').textContent = ''; $('usageSummary').textContent = ''
  event('quorum:output-cleared',null)
  $('captionOverlay').textContent = ''; $('captionOverlay').hidden = true
  await stopAll('camera_off'); $('gesture').textContent = 'Local gestures inactive'; syncButtons()
}
async function ensureSession(scope) {
  if (config.learning) throw Error('Learning camera context is blocked')
  if (!config.configured) throw Error('OpenAI key is not configured')
  if (!$('consent').checked) throw Error('Authorize OpenAI transmission first')
  if (scope === 'observation' && !$('observeConsent').checked) throw Error('Authorize observation and its temporary frame window first')
  if (!$('goal').value.trim()) $('goal').value = 'Help me understand what I am showing or doing. Ask for missing requirements.'
  if (!session) {
    const ticket = generation, created = await post('/session', { consent: true, mode: 'workspace', executor: 'openai', scope, observationConsent: scope === 'observation' && $('observeConsent').checked })
    if (ticket !== generation || !$('consent').checked || scope === 'observation' && !$('observeConsent').checked) { await post('/stop', { id: created.id }); throw Error('Session cancelled') }
    session = created.id
  }
}
function displayResult(result) {
  const m = result.metrics
  $('usageSummary').textContent = m.calls + '/60 calls · $' + m.sessionUsd.toFixed(3) + ' session · $' + m.totalUsd.toFixed(3) + ' total'
  $('metrics').textContent = m.framesSent + ' frames over ' + (m.evidenceWindowMs / 1000).toFixed(1) + ' s · ' + m.latencyMs + ' ms · ' + m.costProvenance + ' · ' + (m.pricingVersion || '')
  if (result.stale) return
  history = (result.presentation?.memory || result.observations).slice(-2000)
  event('quorum:visual', result)
  if (result.questionId && pendingQuestion === result.questionId) { pendingQuestion = null; $('questionStatus').textContent = 'Answered.' }
  if (result.artifactRequest && !artifactEvents.has(result.questionId)) {
    artifactEvents.add(result.questionId); if (artifactEvents.size > 20) artifactEvents.delete(artifactEvents.values().next().value)
    event('quorum:artifact-request', result.artifactRequest)
  }
  if (!outputGate.accept(result, result.displayEpoch)) { if (observation.state().running) status('Observing · no new relevant changes.'); return }
  event('quorum:caption',toVoiceOSResult(result))
  $('captionOverlay').textContent = result.presentation?.spokenSummary || result.presentation?.text || result.observations
  $('captionOverlay').hidden = !captionsEnabled
  const p = result.presentation, text = p?.text || result.observations
  const article = document.createElement('article')
  article.textContent = new Date(result.occurredAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'}) + '\n' + text + (p?.uncertainty ? '\n' + p.uncertainty : '')
  if ($('feed').children.length === 0) $('feed').textContent = ''
  $('feed').prepend(article); while ($('feed').children.length > 10) $('feed').lastElementChild.remove()
  if (p?.kind === 'artifact_request') {
    const brief = document.createElement('details'), title = document.createElement('summary'), content = document.createElement('p')
    title.textContent = 'Document request for Quorum'; content.textContent = p.artifactBrief + '\nSupply the full readable notes in Quorum before generating a complete document.'
    brief.append(title,content); article.append(brief)
  }
  speakAnswer(result)
  status(observation.state().running ? 'Observing.' : observation.state().paused ? 'Paused. Answer uses the retained evidence.' : 'Analysis complete.')
}
async function sendFrames(frames, answerQuestion = false) {
  const ticket = generation, id = session, displayEpoch = outputGate.epoch()
  if (!id || !$('consent').checked) throw Error('Session cancelled')
  status(pendingQuestion ? 'Answering your question…' : 'Checking for useful changes…')
  const result = await post('/analyze', { id, mode: 'workspace', goal: $('goal').value.slice(0, 1000), history, frames, answerQuestion })
  if (ticket !== generation || id !== session) throw Error('Session cancelled')
  return { ...result, displayEpoch }
}
const observation = createObservationLoop({
  limits: config.limits,
  capture: async () => { const frame = await camera.capture(); return { timestamp: frame.timestamp, data: frame.previewUrl } },
  analyze: async frames => { busy = true; syncButtons(); try { return await sendFrames(frames) } finally { busy = false; syncButtons() } },
  onResult: displayResult,
  onStop: reason => { cancellation = cancelBackend(reason); syncButtons() },
  onError: report,
})
$('open').onclick = async () => { try { uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true; await camera.start(); enabled = Boolean($('preview').srcObject); if (enabled) status('Camera active locally.'); syncButtons() } catch { camera.stop(); report(Error('Camera permission denied or device unavailable')) } }
$('off').onclick = stopCamera
$('stop').onclick = () => stopAll()
$('clear').onclick = clearOutput
$('pause').onclick = async () => {
  if (!observation.pause()) return
  cancelSpeech(); pendingQuestion = null; $('questionStatus').textContent = ''; syncButtons()
  try { if (session) await post('/pause', {id:session}); status('Paused. Ask about the retained scene, or Resume. No new frames are stored.') } catch (e) { await stopAll('pause_failed'); report(e) }
}
$('resume').onclick = async () => {
  if (!session || !observation.state().paused || busy || observation.state().analysisBusy) return
  try { await post('/resume', {id:session}); if (!observation.resume()) throw Error('Session expired or previous analysis is finishing.'); status('Observation resumed.'); syncButtons() } catch(e) { await stopAll('resume_failed'); report(e) }
}
$('speak').onchange = () => { if (!$('speak').checked) cancelSpeech(); $('audio').textContent = $('speak').checked ? 'Audio on' : 'Audio off'; event('quorum:audio-state',{enabled:$('speak').checked}) }
$('audio').onclick = () => { $('speak').checked = !$('speak').checked; $('speak').onchange() }
$('captions').onclick = () => { captionsEnabled = !captionsEnabled; $('captions').textContent = captionsEnabled ? 'CC on' : 'CC off'; $('captionOverlay').hidden = !captionsEnabled || !$('captionOverlay').textContent }
$('mic').onclick = () => event('quorum:mic-request',null)
$('consent').onchange = () => { if (!$('consent').checked) void stopAll('consent_revoked') }
$('observeConsent').onchange = () => { if (!$('observeConsent').checked) void stopAll('observation_consent_revoked') }
$('goal').oninput = () => { if (session || starting) void stopAll('goal_changed') }
$('observe').onclick = async () => {
  if (starting || busy || observation.state().running || observation.state().paused) return
  starting = true; syncButtons()
  try {
    if (!enabled) throw Error('Open the camera first')
    await stopAll('new_observation'); await ensureSession('observation')
    uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true
    if (!observation.start()) throw Error('Previous analysis is still finishing. Try again shortly.')
    $('setup').open = false
    status('Observing. First useful update follows the initial capture window and processing.')
  } catch (e) { await stopAll('start_failed'); report(e) }
  finally { starting = false; syncButtons() }
}
async function analyze(answerQuestion = false) {
  if (busy || starting || observation.state().running || observation.state().paused && !answerQuestion) return
  busy = true; syncButtons(); let selected = []
  const ticket = generation
  try {
    await ensureSession(observation.state().paused ? 'observation' : 'single')
    if (observation.state().paused) { selected = observation.snapshot(); if (!selected.length) throw Error('paused_evidence_expired') }
    else if (uploaded) { selected = [uploaded]; uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true }
    else if (enabled) { const frame = await camera.capture(); selected = [{ timestamp: frame.timestamp, data: frame.previewUrl }] }
    else throw Error('Open the camera or upload an image first')
    if (ticket !== generation) throw Error('Session cancelled')
    displayResult(await sendFrames(selected, answerQuestion))
  } catch (e) { if (/expired|blocked|credit|key_missing|budget/.test(e.message) && e.message !== 'paused_evidence_expired') await stopAll('analysis_failed'); report(e) }
  finally { selected.length = 0; busy = false; syncButtons() }
}
$('analyze').onclick = () => analyze()
$('ask').onclick = async () => {
  if (asking || starting) return
  const text = $('question').value.trim(); if (!text || text.length > 1000) { report(Error('invalid_question')); return }
  const state = observation.state()
  if (!state.running && busy) return
  if (state.paused && !observation.snapshot().length) { report(Error('paused_evidence_expired')); return }
  asking = true; syncButtons()
  try {
    await ensureSession(state.running || state.paused ? 'observation' : 'single')
    const q = await post('/question', {id:session, text, source:'ui'}); pendingQuestion = q.questionId
    event('quorum:user-question',{text,timestamp:new Date().toISOString()})
    $('question').value = ''; $('questionStatus').textContent = 'Question queued: ' + text
    if (!state.running) await analyze(true)
  } catch (e) { report(e) }
  finally { asking = false; syncButtons() }
}
$('question').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void $('ask').onclick() } }
$('upload').onchange = async () => {
  try {
    await stopAll('new_upload')
    uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true
    const ticket = generation, file = $('upload').files[0]; $('upload').value = ''; if (!file) return
    if (file.size > 10000000) throw Error('Image exceeds 10 MB')
    const image = await createImageBitmap(file), c = document.createElement('canvas'), scale = Math.min(512 / image.width, 512 / image.height, 1)
    c.width = Math.round(image.width * scale); c.height = Math.round(image.height * scale); c.getContext('2d').drawImage(image, 0, 0, c.width, c.height); image.close()
    if (ticket !== generation) return
    uploaded = { timestamp: new Date().toISOString(), data: c.toDataURL('image/jpeg', 0.7) }; $('still').src = uploaded.data; $('still').hidden = false
    status('Image ready. Ask a question or choose Analyze now.')
  } catch (e) { report(e) }
}
const emitGesture = createGestureGate(g => {
  if (!enabled) return
  $('gesture').textContent = g.gesture + ' (' + g.confidence.toFixed(2) + ')'; event('quorum:gesture', g)
  if (g.gesture === 'open_palm') { event('quorum:control', { eventId: g.eventId, kind: 'cancel', source:'gesture' }); void stopAll('gesture_cancel') }
})
async function setupGestures() {
  try {
    const { FilesetResolver, GestureRecognizer } = await import('./vendor/vision_bundle.mjs'), vision = await FilesetResolver.forVisionTasks(asset('vendor/wasm'))
    recognizer = await GestureRecognizer.createFromOptions(vision, {baseOptions:{modelAssetPath:asset('vendor/gesture_recognizer.task'),delegate:'CPU'},runningMode:'VIDEO',numHands:2})
    gesturesReady = true; $('gesture').textContent = 'Local gestures ready: thumbs-up / open palm'
  } catch { $('gesture').textContent = 'Gestures unavailable. Run npm run camera:assets, then reload. Stop controls remain available.' }
}
syncButtons(); void setupGestures()
setInterval(() => {
  if (!enabled || !gesturesReady || !$('preview').videoWidth || lastVideoTime === $('preview').currentTime) return
  try {
    lastVideoTime = $('preview').currentTime
    const result = recognizer.recognizeForVideo($('preview'), performance.now()), candidates = result.gestures.flat().filter(g=>['Open_Palm','Thumb_Up'].includes(g.categoryName)).sort((a,b)=>b.score-a.score), g = candidates[0]
    emitGesture(g ? ({Open_Palm:'open_palm',Thumb_Up:'thumbs_up'})[g.categoryName] : '',g?.score??0,performance.now())
  } catch { gesturesReady=false; $('gesture').textContent='Gesture processing stopped. Reload to retry.' }
},80)
setInterval(() => { if (observation.state().paused) syncButtons() },1000)
document.addEventListener('visibilitychange',()=>{if(document.hidden)void stopCamera()})
window.addEventListener('pagehide',()=>{void stopCamera()})
window.addEventListener('message',e=>{
  if (e.origin !== window.location.origin || e.source !== window.parent || e.data?.type !== 'quorum-camera-command') return
  if (e.data.action === 'ask' && typeof e.data.text === 'string' && e.data.text.length <= 1000) { $('question').value = e.data.text; void $('ask').onclick() }
  if (e.data.action === 'speak') { $('speak').checked = e.data.enabled === true; $('speak').onchange() }
})

