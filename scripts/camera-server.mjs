import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { stripTypeScriptTypes } from 'node:module'
import { resolve, join } from 'node:path'
import { createVisionService, CameraError, LIMITS } from '../src/features/camera/core.mjs'
import { createOpenAIExecutor } from '../src/features/camera/executors.mjs'
import { toVoiceOSResult } from '../src/features/camera/output.mjs'
import { createOpenAITranscriber } from '../src/features/camera/speech.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
try { process.loadEnvFile(join(root, '.env.local')) } catch {}
const port = Number(process.env.QUORUM_CAMERA_PORT || 4317)
const origin = `http://127.0.0.1:${port}`, csrf = randomBytes(24).toString('hex')
const services = new Map([
  ['openai', createVisionService({ executor: createOpenAIExecutor({ key: process.env.QUORUM_OPENAI_API_KEY }), transcriber:createOpenAITranscriber({key:process.env.QUORUM_OPENAI_API_KEY}), ledgerPath: join(root, '.local/camera-budget.json'), learning: process.env.QUORUM_CAMERA_LEARNING === 'true' })],
])
const owners = new Map()
let busy = false, lastCall = -Infinity
const assets = new Map([
  ['/', ['dev/camera/index.html', 'text/html']], ['/app.mjs', ['dev/camera/app.mjs', 'text/javascript']],
  ['/gestures.mjs', ['src/features/camera/gestures.mjs', 'text/javascript']], ['/browser.mjs', ['src/features/camera/browser.ts', 'text/javascript']],
  ['/observation.mjs', ['src/features/camera/observation.mjs', 'text/javascript']],
  ['/output.mjs', ['src/features/camera/output.mjs', 'text/javascript']],
])
const vendorFiles = new Set(['vision_bundle.mjs', 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm', 'wasm/vision_wasm_nosimd_internal.js', 'wasm/vision_wasm_nosimd_internal.wasm', 'gesture_recognizer.task'])
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'")
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=()')
  const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }
  try {
    if (req.headers.host !== new URL(origin).host) throw new CameraError('invalid_host', 403)
    const path = new URL(req.url, origin).pathname
    if (req.method === 'GET' && path === '/config') return send(200, { csrf, limits: LIMITS, usage: services.get('openai').usage(), configured: Boolean(process.env.QUORUM_OPENAI_API_KEY), learning: process.env.QUORUM_CAMERA_LEARNING === 'true' })
    if (req.method === 'GET' && (assets.has(path) || path.startsWith('/vendor/'))) {
      let file, mime
      if (assets.has(path)) [file, mime] = assets.get(path)
      else {
        const name = path.slice(8)
        if (!vendorFiles.has(name)) throw new CameraError('not_found', 404)
        file = '.local/camera-assets/' + name; mime = name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.task') ? 'application/octet-stream' : 'text/javascript'
      }
      let data = await readFile(resolve(root, file))
      if (file.endsWith('.ts')) data = Buffer.from(stripTypeScriptTypes(data.toString(), { mode: 'strip' }))
      res.writeHead(200, { 'Content-Type': mime }); res.end(data); return
    }
    if (req.method !== 'POST' || !['/session', '/analyze', '/transcribe', '/stop', '/pause', '/resume', '/question', '/result'].includes(path)) throw new CameraError('not_found', 404)
    if (req.headers.origin !== origin || req.headers['x-quorum-token'] !== csrf || req.headers['content-type'] !== 'application/json') throw new CameraError('not_authorized', 403)
    let bytes = 0; const chunks = []
    for await (const chunk of req) { bytes += chunk.length; if (bytes > LIMITS.maxFrames * 200000 + 20000) throw new CameraError('request_too_large', 413); chunks.push(chunk) }
    let body
    try { body = JSON.parse(Buffer.concat(chunks).toString()) } catch { throw new CameraError('invalid_json') }
    if (path === '/session') return send(200, (() => { if (!process.env.QUORUM_OPENAI_API_KEY) throw new CameraError('key_missing', 503); const service = services.get(body.executor ?? 'openai'); if (!service) throw new CameraError('executor_unavailable', 503); const result = service.start(body); owners.set(result.id, service); return result })())
    const service = owners.get(body.id)
    if (path === '/stop') { service?.stop(body.id); owners.delete(body.id); return send(200, { stopped: true }) }
    if (!service) throw new CameraError('session_expired', 403)
    if (path === '/pause') return send(200, service.interrupt(body.id))
    if (path === '/resume') return send(200, service.resume(body.id))
    if (path === '/question') return send(200, service.question(body.id, body))
    if (path === '/result') { const latest = service.latest(body.id, body.questionId); return send(200, { status: latest.status, result: latest.result ? toVoiceOSResult(latest.result) : null }) }
    if (path === '/transcribe') {
      const abort=()=>{if(!res.writableEnded)service.stop(body.id)};res.on('close',abort)
      try{send(200,await service.transcribe(body.id,body))}finally{res.off('close',abort)}
      return
    }
    if (busy || Date.now() - lastCall < LIMITS.intervalMs) throw new CameraError('rate_limit', 429)
    busy = true; lastCall = Date.now()
    const abort = () => { if (!res.writableEnded) service.stop(body.id) }
    res.on('close', abort)
    try { send(200, await service.analyze(body.id, body)) } finally { busy = false; res.off('close', abort) }
  } catch (e) { if (!res.headersSent) send(e instanceof CameraError ? e.status : 500, { error: e instanceof CameraError ? e.code : 'request_failed' }); else res.end() }
})
server.requestTimeout = 35000; server.headersTimeout = 10000
server.listen(port, '127.0.0.1', () => console.log(`Quorum camera (local gestures + on-demand vision): ${origin}`))
