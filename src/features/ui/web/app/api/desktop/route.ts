import { connection } from 'next/server'
import { authorizedDesktopRequest as authorized } from '@/lib/desktop-auth'
import { listConnections, connect, prepare, executeRun, cancelRun } from '@/lib/desktop-server'
import { enqueueVoice, nextVoiceCommands, finishVoiceCommand } from '@/lib/voice-inbox'

export async function GET(request: Request) {
  await connection()
  if (!authorized(request)) return Response.json({ error: 'Desktop session required.' }, { status: 403 })
  return Response.json({ connections: await listConnections() }, { headers: { 'Cache-Control': 'no-store' } })
}
export async function POST(request: Request) {
  if (!authorized(request)) return Response.json({ error: 'Desktop session required.' }, { status: 403 })
  try {
    const reader = request.body?.getReader()
    if (!reader) throw new Error('Request body required.')
    let length = 0
    const chunks: Uint8Array[] = []
    while (true) { const { value, done } = await reader.read(); if (done) break; length += value.length; if (length > 65536) { await reader.cancel(); throw new Error('Request too large.') } chunks.push(value) }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (input.action === 'voice-enqueue') return Response.json(await enqueueVoice(input.command), { headers: { 'Cache-Control': 'no-store' } })
    if (input.action === 'voice-next') return Response.json(nextVoiceCommands(), { headers: { 'Cache-Control': 'no-store' } })
    if (input.action === 'voice-reply') return Response.json(finishVoiceCommand(input.id, input.result, input.error))
    if (input.action === 'connect') return Response.json({ connection: await connect(input) })
    if (input.action === 'prepare') return Response.json(await prepare(input.request))
    if (input.action === 'cancel') return Response.json(cancelRun(String(input.requestId)))
    if (input.action === 'execute') return new Response(executeRun(String(input.requestId)), { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } })
    throw new Error('Unsupported action.')
  } catch (e) {
    // Provider SDK bodies may contain private request data. Only allow fixed local messages.
    const message = e instanceof Error ? e.message : ''
    const allowed = /^(Connect an API|Enter a request|Choose an installed|That model is not|Choose a local model|CLI execution is not|Provide a valid key|Unsupported API|Invalid preference|The plan is missing|This request already|Too many open|Request too large|Model name is too long)/
    return Response.json({ error: allowed.test(message) ? message : 'The request failed. Check your connection, model name, and available usage.' }, { status: 400 })
  }
}
