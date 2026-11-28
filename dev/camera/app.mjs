import { createBrowserCamera } from '/browser.mjs'
import { createGestureGate } from '/gestures.mjs'
import { createObservationLoop } from '/observation.mjs'
const $ = id => document.getElementById(id)
const config = await fetch('/config').then(r => r.json())
const camera = createBrowserCamera($('preview'))
let enabled = false, session = null, busy = false, starting = false, generation = 0, history = '', uploaded = null, recognizer = null, lastVideoTime = -1, gesturesReady = false, cancellation = Promise.resolve()
function status(text) { $('status').textContent = text }
function event(name, detail) { window.dispatchEvent(new CustomEvent(name, { detail })) }
async function post(path, data) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Quorum-Token': config.csrf }, body: JSON.stringify(data) })
  const body = await res.json(); if (!res.ok) throw Error(body.error || 'request_failed'); return body
}
function syncButtons() {
  const running = observation.state().running, unavailable = !config.configured || config.learning
  $('observe').disabled = unavailable || running || busy || starting || !enabled
  $('analyze').disabled = unavailable || running || busy || starting
  $('open').disabled = enabled
  $('observationState').textContent = running ? 'OBSERVING: selected video frames go to OpenAI automatically, at most once every 5 seconds.' : 'Observation off: camera and hand gestures stay local until you request analysis.'
}
function report(e) { status(e.message || 'Operation failed') }
async function cancelBackend(reason = 'stopped') {
  generation++; const old = session; session = null; history = ''
  status(reason === 'duration_limit' ? 'Five-minute limit reached. Observation stopped and frame window cleared.' : enabled ? 'Camera active locally. Analysis stopped; frame window cleared.' : 'Camera off. Frame window cleared.')
  syncButtons()
  if (old) await post('/stop', { id: old }).catch(() => {})
}
function stopAll(reason = 'stopped') {
  if (observation.stop(reason)) return cancellation
  return cancelBackend(reason)
}
async function stopCamera() {
  camera.stop(); enabled = false; uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true; $('upload').value = ''
  $('feed').textContent = 'Camera off. Captured frames and session context cleared.'; $('metrics').textContent = ''
  await stopAll('camera_off'); $('gesture').textContent = 'Local gestures inactive'; syncButtons()
}
async function ensureSession(scope) {
  if (config.learning) throw Error('Learning camera context is blocked')
  if (!config.configured) throw Error('OpenAI key is not configured')
  if (!$('consent').checked) throw Error('Authorize OpenAI transmission first')
  if (scope === 'observation' && !$('observeConsent').checked) throw Error('Authorize observation and its temporary frame window first')
  if (!$('goal').value.trim()) throw Error('Describe the project and your goal first')
  if (!session) {
    const ticket = generation, created = await post('/session', { consent: true, mode: 'workspace', executor: 'openai', scope, observationConsent: scope === 'observation' && $('observeConsent').checked })
    if (ticket !== generation || !$('consent').checked || scope === 'observation' && !$('observeConsent').checked) { await post('/stop', { id: created.id }); throw Error('Session cancelled') }
    session = created.id
  }
}
function displayResult(result) {
  history = result.observations.slice(-2000)
  const article = document.createElement('article'); article.textContent = new Date(result.occurredAt).toLocaleTimeString() + '\n' + result.observations + '\n\nUncertainty: ' + result.uncertainty
  if ($('feed').children.length === 0) $('feed').textContent = ''
  $('feed').prepend(article); while ($('feed').children.length > 10) $('feed').lastElementChild.remove()
  const m = result.metrics
  $('metrics').textContent = m.calls + '/60 calls · $' + m.sessionUsd.toFixed(4) + ' session / $0.50 · $' + m.totalUsd.toFixed(4) + ' total / $1 · ' + m.framesSent + ' frames over ' + (m.evidenceWindowMs / 1000).toFixed(1) + ' s · ' + m.latencyMs + ' ms · ' + m.costProvenance + ' · ' + (m.pricingVersion || '')
  event('quorum:visual', result)
  status(observation.state().running ? 'Observing your process. OpenAI + local gestures active.' : 'Analysis complete. Observation off.')
}
async function sendFrames(frames) {
  const ticket = generation, id = session
  if (!id || !$('consent').checked) throw Error('Session cancelled')
  status('OpenAI analyzing ' + frames.length + ' timestamped frame(s)' + (observation.state().running ? '. Observation remains active.' : '.'))
  const result = await post('/analyze', { id, mode: 'workspace', goal: $('goal').value.slice(0, 1000), history, frames })
  if (ticket !== generation || id !== session) throw Error('Session cancelled')
  return result
}
const observation = createObservationLoop({
  limits: config.limits,
  capture: async () => { const frame = await camera.capture(); return { timestamp: frame.timestamp, data: frame.previewUrl } },
  analyze: async frames => { busy = true; syncButtons(); try { return await sendFrames(frames) } finally { busy = false; syncButtons() } },
  onResult: displayResult,
  onStop: reason => { cancellation = cancelBackend(reason); syncButtons() },
  onError: report,
})
$('open').onclick = async () => { try { uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true; await camera.start(); enabled = Boolean($('preview').srcObject); if (enabled) status('Camera active. Hand gestures stay local; observation is off.'); syncButtons() } catch { camera.stop(); report(Error('Camera permission denied or device unavailable')) } }
$('off').onclick = stopCamera
$('pause').onclick = () => stopAll()
$('consent').onchange = () => { if (!$('consent').checked) void stopAll('consent_revoked') }
$('observeConsent').onchange = () => { if (!$('observeConsent').checked) void stopAll('observation_consent_revoked') }
$('goal').oninput = () => { if (session || starting) void stopAll('goal_changed') }
$('observe').onclick = async () => {
  if (starting || busy || observation.state().running) return
  starting = true; syncButtons()
  try {
    if (!enabled) throw Error('Open the camera first')
    await stopAll('new_observation')
    await ensureSession('observation')
    uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true
    if (!observation.start()) throw Error('Previous analysis is still finishing. Try again shortly.')
    status('OBSERVING: targeting 2 fps locally; first OpenAI update in about 5 seconds plus processing time.')
  } catch (e) { await stopAll('start_failed'); report(e) }
  finally { starting = false; syncButtons() }
}
async function analyze() {
  if (busy || starting || observation.state().running) return
  busy = true; syncButtons(); let selected = []
  const ticket = generation
  try {
    await ensureSession('single')
    if (uploaded) { selected = [uploaded]; uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true }
    else if (enabled) { const frame = await camera.capture(); selected = [{ timestamp: frame.timestamp, data: frame.previewUrl }] }
    else throw Error('Open the camera or upload an image first')
    if (ticket !== generation) throw Error('Session cancelled')
    displayResult(await sendFrames(selected))
  } catch (e) { if (/expired|blocked|credit|key_missing|budget/.test(e.message)) await stopAll('analysis_failed'); report(e) }
  finally { selected.length = 0; busy = false; syncButtons() }
}
$('analyze').onclick = analyze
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
    status('Image ready. Analyze now sends only this image.')
  } catch (e) { report(e) }
}
const emitGesture = createGestureGate(g => {
  if (!enabled) return
  $('gesture').textContent = g.gesture + ' (' + g.confidence.toFixed(2) + ')'
  event('quorum:gesture', g)
  if (g.gesture === 'open_palm') { event('quorum:control', { eventId: g.eventId, kind: 'cancel', source: 'gesture' }); void stopAll('gesture_cancel') }
})
async function setupGestures() {
  try {
    const { FilesetResolver, GestureRecognizer } = await import('/vendor/vision_bundle.mjs')
    const vision = await FilesetResolver.forVisionTasks('/vendor/wasm')
    recognizer = await GestureRecognizer.createFromOptions(vision, { baseOptions: { modelAssetPath: '/vendor/gesture_recognizer.task', delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 2 })
    gesturesReady = true; $('gesture').textContent = 'Local gestures ready: thumbs-up / open palm'
  } catch { $('gesture').textContent = 'Gestures unavailable. Run npm run camera:assets, then reload. Stop controls remain available.' }
}
syncButtons()
void setupGestures()
setInterval(() => {
  if (!enabled || !gesturesReady || !$('preview').videoWidth || lastVideoTime === $('preview').currentTime) return
  try {
    lastVideoTime = $('preview').currentTime
    const r = recognizer.recognizeForVideo($('preview'), performance.now())
    const candidates = r.gestures.flat().filter(g => ['Open_Palm','Thumb_Up'].includes(g.categoryName)).sort((a,b) => b.score - a.score)
    const g = candidates[0]; emitGesture(g ? ({ Open_Palm: 'open_palm', Thumb_Up: 'thumbs_up' })[g.categoryName] : '', g?.score ?? 0, performance.now())
  } catch { gesturesReady = false; $('gesture').textContent = 'Gesture processing stopped. Reload to retry.' }
}, 80)
document.addEventListener('visibilitychange', () => { if (document.hidden) void stopCamera() })
window.addEventListener('pagehide', () => { void stopCamera() })
