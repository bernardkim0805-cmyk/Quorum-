import { createBrowserCamera } from '/browser.mjs'
import { createGestureGate } from '/gestures.mjs'
const $ = id => document.getElementById(id)
const config = await fetch('/config').then(r => r.json())
$('variant').textContent = config.variant === 'hybrid' ? 'Hybrid camera' : 'OpenAI camera'
$('watch').disabled = !config.liveDemo; $('review').disabled = !config.liveDemo
if (!config.liveDemo) $('metrics').textContent = 'On-demand mode. Live assistance requires the separately authorized camera:live demo launch.'
else $('metrics').textContent = 'Live demo extension · selected frames retained in memory for up to 60 samples, cleared when camera stops.'
const camera = createBrowserCamera($('preview'))
let enabled = false, watching = false, session = null, sessionStarted = 0, busy = false, generation = 0, history = '', frames = [], uploaded = null, lastAnalysis = 0, signature = null, change = 1, recognizer = null, lastVideoTime = -1, gesturesReady = false
function status(text) { $('status').textContent = text }
function event(name, detail) { window.dispatchEvent(new CustomEvent(name, { detail })) }
async function post(path, data) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Quorum-Token': config.csrf }, body: JSON.stringify(data) })
  const body = await res.json(); if (!res.ok) throw Error(body.error || 'request_failed'); return body
}
function report(e) { status(e.message || 'Operation failed') }
async function stopWatching() {
  generation++; watching = false
  const old = session; session = null
  if (old) await post('/stop', { id: old }).catch(() => {})
  status(enabled ? 'Camera active · cloud watching stopped' : 'Camera off')
}
async function stopCamera() { camera.stop(); enabled = false; frames = []; signature = null; uploaded = null; history = ''; $('still').hidden = true; await stopWatching(); $('gesture').textContent = 'Local gestures inactive' }
$('open').onclick = async () => { try { uploaded = null; $('still').hidden = true; await camera.start(); enabled = Boolean($('preview').srcObject); if (enabled) status('Camera active · no cloud transmission yet') } catch { camera.stop(); report(Error('Camera permission denied or device unavailable')) } }
$('off').onclick = stopCamera
$('pause').onclick = stopWatching
$('consent').onchange = () => { if (!$('consent').checked) void stopWatching() }
async function ensureSession() {
  if (config.learning) throw Error('Learning camera context is blocked')
  if (!$('consent').checked) throw Error('Authorize OpenAI transmission first')
  if (!$('goal').value.trim()) throw Error('Describe the project and your goal first')
  if (!session) {
    const ticket = generation, created = await post('/session', { consent: true, mode: 'workspace' })
    if (ticket !== generation || !$('consent').checked) { await post('/stop', { id: created.id }); throw Error('Session cancelled') }
    session = created.id; sessionStarted = performance.now(); history = ''; generation++
  }
}
async function sample() {
  if (!enabled || !$('preview').videoWidth) return
  const frame = await camera.capture()
  frames.push({ timestamp: frame.timestamp, data: frame.previewUrl }); frames = frames.slice(-60)
  const c = document.createElement('canvas'); c.width = 24; c.height = 18
  const ctx = c.getContext('2d'); ctx.drawImage($('preview'), 0, 0, 24, 18)
  const data = ctx.getImageData(0, 0, 24, 18).data
  if (signature) { let delta = 0; for (let i = 0; i < data.length; i += 4) delta += Math.abs(data[i] - signature[i]); change = Math.max(change, delta / (data.length / 4) / 255) }
  signature = data
}
async function analyze(review = false) {
  if (busy) return
  try {
    await ensureSession()
    if (!config.liveDemo) frames = []
    if (enabled) await sample()
    if (!session || !$('consent').checked) throw Error('Session cancelled')
    let selected
    if (uploaded) selected = [uploaded]
    else if (review && frames.length > 2) selected = [frames[0], frames[Math.floor(frames.length / 2)], frames.at(-1)]
    else selected = frames.length > 1 ? [frames[Math.max(0, frames.length - 5)], frames.at(-1)] : frames.slice(-1)
    if (!selected.length) throw Error('Open the camera or upload an image first')
    busy = true; const ticket = generation, id = session; lastAnalysis = performance.now(); change = 0
    status('Camera active · OpenAI analyzing selected frames')
    const result = await post('/analyze', { id, mode: 'workspace', goal: (review ? 'Review the visible process and possible mistakes: ' : '') + $('goal').value.slice(0, 900), history: history.slice(-2000), frames: selected })
    if (ticket !== generation || id !== session) return
    history = result.observations.slice(-2000)
    if ($('feed').textContent === 'Waiting for an authorized session.') $('feed').textContent = ''
    if ($('feed').lastElementChild?.dataset.text !== result.observations) {
      const article = document.createElement('article'); article.dataset.text = result.observations; article.textContent = new Date(result.occurredAt).toLocaleTimeString() + '\n' + result.observations; $('feed').prepend(article)
      while ($('feed').children.length > 20) $('feed').lastElementChild.remove()
    }
    const m = result.metrics
    $('metrics').textContent = `${m.calls}/60 calls · $${m.sessionUsd.toFixed(4)} session · $${m.totalUsd.toFixed(4)} total · ${m.latencyMs} ms · ${m.framesSent} frames`
    event('quorum:visual', result)
    if (!config.liveDemo) { frames = []; await stopWatching() }
    status(watching ? 'Camera active · live assistance enabled' : 'Analysis complete · watching inactive')
  } catch (e) { report(e); if (/limit|expired|blocked|credit|key_missing/.test(e.message)) { await stopWatching(); report(e) } }
  finally { busy = false }
}
$('watch').onclick = async () => { try { if (!config.liveDemo) throw Error('Live demo is not enabled'); if (!enabled) throw Error('Open the camera first'); uploaded = null; $('still').hidden = true; await ensureSession(); watching = true; await analyze() } catch (e) { report(e) } }
$('analyze').onclick = () => analyze()
$('review').onclick = () => analyze(true)
$('upload').onchange = async () => {
  try {
    await stopWatching()
    const file = $('upload').files[0]; if (!file) return
    if (file.size > 10000000) throw Error('Image exceeds 10 MB')
    const image = await createImageBitmap(file), c = document.createElement('canvas'), scale = Math.min(512 / image.width, 512 / image.height, 1)
    c.width = Math.round(image.width * scale); c.height = Math.round(image.height * scale); c.getContext('2d').drawImage(image, 0, 0, c.width, c.height); image.close()
    uploaded = { timestamp: new Date().toISOString(), data: c.toDataURL('image/jpeg', 0.7) }; $('still').src = uploaded.data; $('still').hidden = false
    status('Image ready · Analyze now sends it only after consent')
  } catch (e) { report(e) }
}
const emitGesture = createGestureGate(g => {
  if (!enabled) return
  $('gesture').textContent = `${g.gesture} (${g.confidence.toFixed(2)})`
  event('quorum:gesture', g)
  if (g.gesture === 'open_palm') {
    event('quorum:control', { eventId: g.eventId, kind: 'cancel', source: 'gesture' })
    void stopWatching()
  }
})
async function setupGestures() {
  if (config.variant !== 'hybrid') return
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
setInterval(async () => {
  if (!enabled) return
  try {
    if (watching && performance.now() - sessionStarted >= config.limits.durationMs) { await stopWatching(); frames = []; history = ''; status('Five-minute session ended · timeline cleared'); return }
    if (watching) await sample()
    if (watching && !busy && performance.now() - lastAnalysis >= 5000 && (config.variant === 'openai' || change > 0.06 || performance.now() - lastAnalysis >= 15000)) await analyze()
  } catch (e) { report(e) }
}, 1000)
document.addEventListener('visibilitychange', () => { if (document.hidden) void stopCamera() })
window.addEventListener('pagehide', () => { camera.stop(); if (session) void post('/stop', { id: session }).catch(() => {}) })
