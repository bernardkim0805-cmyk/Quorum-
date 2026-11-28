import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createQuorumServer } from './mcp-service.mjs'

const port = 19874
const directory = path.join(homedir(), 'Library/Application Support/Quorum/voiceos')
await mkdir(directory, { recursive: true, mode: 0o700 })
let token
try { token = JSON.parse(await readFile(path.join(directory, 'http.json'), 'utf8')).token } catch {}
if (!/^[a-f0-9]{32}$/.test(token ?? '')) token = randomBytes(16).toString('hex')
const endpoint = '/mcp/' + token
const url = `http://127.0.0.1:${port}${endpoint}`
const http = createServer(async (request, response) => {
  const reject = (status, message) => { response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ error: message })) }
  if (!['127.0.0.1:' + port, 'localhost:' + port].includes(request.headers.host)) return reject(403, 'Local connection required.')
  if (request.headers.origin && request.headers.origin !== 'http://127.0.0.1:' + port) return reject(403, 'Origin not allowed.')
  if (request.url !== endpoint) return reject(404, 'Not found.')
  if (request.method !== 'POST') { response.setHeader('Allow', 'POST'); return reject(405, 'Use MCP POST.') }
  let size = 0, chunks = []
  try {
    for await (const chunk of request) { size += chunk.length; if (size > 65536) return reject(413, 'Request too large.'); chunks.push(chunk) }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const server = createQuorumServer()
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    response.on('close', () => { void transport.close(); void server.close() })
    await server.connect(transport)
    await transport.handleRequest(request, response, body)
  } catch { if (!response.headersSent) reject(400, 'Invalid MCP request.'); else response.end() }
})
http.on('error', () => { console.error('Quorum local URL could not start; port 19874 may already be in use.'); process.exitCode = 1 })
http.listen(port, '127.0.0.1', async () => {
  await writeFile(path.join(directory, 'http.json'), JSON.stringify({ token, url, port }), { mode: 0o600 })
  console.log('Quorum MCP URL ready: ' + url)
})
