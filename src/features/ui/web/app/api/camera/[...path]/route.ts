import { authorizedDesktopRequest } from '@/lib/desktop-auth'

// Same-origin bridge to the existing loopback camera service. No credentials pass through it.

const allowed = new Set(['view','config','app.mjs','browser.mjs','gestures.mjs','observation.mjs','output.mjs','vendor/vision_bundle.mjs','vendor/gesture_recognizer.task','vendor/wasm/vision_wasm_internal.js','vendor/wasm/vision_wasm_internal.wasm','session','analyze','transcribe','pause','resume','stop','question','result'])
const actions = new Set(['session','analyze','transcribe','pause','resume','stop','question','result'])
async function handle(request: Request, context: { params: Promise<{ path: string[] }> }) {
  // Next's development request URL can normalize 127.0.0.1 to localhost.
  // The validated Host identifies the browser origin; never accept a remote host.
  const internal = new URL(request.url)
  const url = new URL(internal.protocol + '//' + (request.headers.get('host') || internal.host))
  const local = ['127.0.0.1','localhost','[::1]'].includes(url.hostname)
  const authorized = process.env.QUORUM_DESKTOP_TOKEN ? authorizedDesktopRequest(request) : process.env.NODE_ENV === 'development' && local
  if (!local || !authorized || request.headers.get('origin') && request.headers.get('origin') !== url.origin) return Response.json({error:'Camera session required.'},{status:403})
  const path = (await context.params).path.join('/')
  if (!allowed.has(path) || (request.method === 'POST') !== actions.has(path)) return Response.json({error:'not_found'},{status:404})
  const port = Number(process.env.QUORUM_CAMERA_PORT || 4317)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return Response.json({error:'camera_unavailable'},{status:503})
  const upstream = `http://127.0.0.1:${port}`
  try {
    const headers = new Headers()
    let body: Uint8Array | undefined
    if (request.method === 'POST') {
      if (request.headers.get('content-type') !== 'application/json' || request.headers.get('origin') !== url.origin) return Response.json({error:'not_authorized'},{status:403})
      const reader = request.body?.getReader(); if (!reader) throw Error()
      const chunks: Uint8Array[] = []; let length = 0
      while (true) {const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>2420000){await reader.cancel();return Response.json({error:'request_too_large'},{status:413})}chunks.push(value)}
      body = Buffer.concat(chunks)
      headers.set('Content-Type','application/json'); headers.set('Origin',upstream); headers.set('X-Quorum-Token',request.headers.get('x-quorum-token') || '')
    }
    const response = await fetch(upstream + (path === 'view' ? '/' : '/' + path),{method:request.method,headers,body:body as BodyInit | undefined,cache:'no-store',redirect:'error',signal:AbortSignal.any([request.signal,AbortSignal.timeout(35000)])})
    const outgoing = new Headers(response.headers)
    outgoing.delete('content-encoding');outgoing.delete('content-length')
    outgoing.set('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'self'")
    return new Response(response.body,{status:response.status,headers:outgoing})
  } catch {
    if (path === 'view') return new Response('<p style="font:16px system-ui;padding:30px">Camera service unavailable. In the Camera.hybrid checkout, run <b>npm run camera:assets</b>, then <b>npm run camera</b>, and reopen Camera mode.</p>',{status:503,headers:{'Content-Type':'text/html','Cache-Control':'no-store'}})
    return Response.json({error:'camera_unavailable'},{status:503})
  }
}
export const GET = handle
export const POST = handle



