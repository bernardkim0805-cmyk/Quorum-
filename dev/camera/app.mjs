import { createBrowserCamera } from '/browser.mjs'
import { createGestureGate } from '/gestures.mjs'
const $ = id => document.getElementById(id)
const config = await fetch('/config').then(r => r.json())
$('executor').querySelector('[value="openai"]').disabled = !config.configured
const camera = createBrowserCamera($('preview'))
let enabled = false, session = null, busy = false, generation = 0, history = '', uploaded = null, recognizer = null, lastVideoTime = -1, gesturesReady = false
function status(text) { $('status').textContent = text }
function event(name, detail) { window.dispatchEvent(new CustomEvent(name, { detail })) }
async function post(path, data) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Quorum-Token': config.csrf }, body: JSON.stringify(data) })
  const body = await res.json(); if (!res.ok) throw Error(body.error || 'request_failed'); return body
}
function report(e) { status(e.message || 'Operation failed') }
async function stopSession() { generation++; const old = session; session = null; history = ''; if (old) await post('/stop', { id: old }).catch(() => {}); status(enabled ? 'Camera active · analysis stopped' : 'Camera off') }
async function stopCamera() { camera.stop(); enabled = false; uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true; await stopSession(); $('gesture').textContent = 'Local gestures inactive' }
$('open').onclick = async () => { try { uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true; await camera.start(); enabled = Boolean($('preview').srcObject); if (enabled) status('Camera active · local gestures only') } catch { camera.stop(); report(Error('Camera permission denied or device unavailable')) } }
$('off').onclick = stopCamera
$('pause').onclick = stopSession
$('executor').onchange = async () => { $('consent').checked = false; await stopSession() }
$('consent').onchange = () => { if (!$('consent').checked) void stopSession() }
async function ensureSession() {
  if (config.learning) throw Error('Learning camera context is blocked')
  if (!$('consent').checked) throw Error('Authorize the selected vision agent first')
  if (!$('goal').value.trim()) throw Error('Describe the project and your goal first')
  if (!session) {
    const ticket = generation, created = await post('/session', { consent: true, mode: 'workspace', executor: $('executor').value })
    if (ticket !== generation || !$('consent').checked) { await post('/stop', { id: created.id }); throw Error('Session cancelled') }
    session = created.id
  }
}
async function analyze() {
  if (busy) return
  busy = true
  let selected = []
  const ticket = generation
  try {
    await ensureSession()
    if (uploaded) { selected = [uploaded]; uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true }
    else if (enabled) { const frame = await camera.capture(); selected = [{ timestamp: frame.timestamp, data: frame.previewUrl }] }
    else throw Error('Open the camera or upload an image first')
    if (ticket !== generation || !session || !$('consent').checked) throw Error('Session cancelled')
    const id = session
    status('Selected vision agent analyzing this capture')
    const result = await post('/analyze', { id, mode: 'workspace', goal: $('goal').value.slice(0, 1000), history, frames: selected })
    if (ticket !== generation || id !== session) return
    history = result.observations.slice(-2000)
    $('feed').textContent = result.observations + '\n\nUncertainty: ' + result.uncertainty
    const m = result.metrics
    $('metrics').textContent = m.calls + '/60 calls · cost: ' + (m.costUsd === null ? m.costProvenance : '$' + m.costUsd.toFixed(4) + ' (' + m.costProvenance + ')') + ' · ' + (m.pricingVersion || 'no monetary pricing') + ' · ' + m.latencyMs + ' ms · ' + m.framesSent + ' frame(s)'
    event('quorum:visual', result)
    status('Analysis complete · camera remains local until another click')
  } catch (e) { report(e); if (/expired|blocked|credit|key_missing/.test(e.message)) { await stopSession(); report(e) } }
  finally { selected.length = 0; busy = false }
}
// This is the only analysis entry point: one explicit click, one bounded request.
$('analyze').onclick = analyze
$('upload').onchange = async () => {
  try {
    await stopSession()
    uploaded = null; $('still').removeAttribute('src'); $('still').hidden = true
    const ticket = generation, file = $('upload').files[0]; if (!file) return
    if (file.size > 10000000) throw Error('Image exceeds 10 MB')
    const image = await createImageBitmap(file), c = document.createElement('canvas'), scale = Math.min(512 / image.width, 512 / image.height, 1)
    c.width = Math.round(image.width * scale); c.height = Math.round(image.height * scale); c.getContext('2d').drawImage(image, 0, 0, c.width, c.height); image.close()
    if (ticket !== generation) return
    uploaded = { timestamp: new Date().toISOString(), data: c.toDataURL('image/jpeg', 0.7) }; $('still').src = uploaded.data; $('still').hidden = false
    status('Image ready · only Analyze now sends it')
  } catch (e) { report(e) }
}
const emitGesture = createGestureGate(g => {
  if (!enabled) return
  $('gesture').textContent = `${g.gesture} (${g.confidence.toFixed(2)})`
  event('quorum:gesture', g)
  if (g.gesture === 'open_palm') {
    event('quorum:control', { eventId: g.eventId, kind: 'cancel', source: 'gesture' })
    void stopSession()
  }
})
async function setupGestures() {
  try {
    const { FilesetResolver, GestureRecognizer } = await import('/vendor/vision_bundle.mjs')
    const vision = await FilesetResolver.forVisionTasks('/vendor/wasm')
    recognizer = await GestureRecognizer.createFromOptions(vision, { baseOptions: { modelAssetPath: '/vendor/gesture_recognizer.task', delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 2 })
    gesturesReady = true; $('gesture').textContent = 'Local gestures ready · thumbs-up / open palm'
  } catch { $('gesture').textContent = 'Gestures unavailable · run npm run camera:assets, then reload. Cloud analysis still requires consent.' }
}
await setupGestures()
setInterval(() => {
  if (!enabled || !gesturesReady || !$('preview').videoWidth || lastVideoTime === $('preview').currentTime) return
  try {
    lastVideoTime = $('preview').currentTime
    const r = recognizer.recognizeForVideo($('preview'), performance.now())
    const candidates = r.gestures.flat().filter(g => ['Open_Palm','Thumb_Up'].includes(g.categoryName)).sort((a,b) => b.score - a.score)
    const g = candidates[0]; emitGesture(g ? ({ Open_Palm: 'open_palm', Thumb_Up: 'thumbs_up' })[g.categoryName] : '', g?.score ?? 0, performance.now())
  } catch { gesturesReady = false; $('gesture').textContent = 'Gesture processing stopped · reload to retry' }
}, 80)
document.addEventListener('visibilitychange', () => { if (document.hidden) void stopCamera() })
window.addEventListener('pagehide', () => { camera.stop(); if (session) void post('/stop', { id: session }).catch(() => {}) })
