import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import manifest from './voiceos.integration.json' with { type: 'json' }
const { startVoiceBridge } = createRequire(import.meta.url)('../../desktop/voice-bridge.cjs')

test('VoiceOS integration speaks real MCP stdio and reaches the authenticated socket', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'q-mcp-'))
  const commands = []
  const bridge = await startVoiceBridge({ directory, dispatch: async (command) => { commands.push(command); return { status: 'opened', message: 'Fixture project opened.' } } })
  const client = new Client({ name: 'quorum-integration-test', version: '1.0.0' })
  const transport = new StdioClientTransport({ command: process.execPath, args: [new URL('../../desktop/.stage/voiceos-integration/server.cjs', import.meta.url).pathname], env: { ...process.env, QUORUM_VOICE_PROFILE_DIR: directory, QUORUM_VOICE_NO_LAUNCH: '1' }, stderr: 'pipe' })
  try {
    await client.connect(transport)
    const listed = await client.listTools()
    assert.deepEqual(listed.tools.map((t) => t.name).sort(), manifest.tools.map((t) => t.name).sort())
    for (const tool of manifest.tools) {
      const args = tool.name === 'quorum_submit_task' ? { instruction: 'Synthetic fixture', project_name: 'Fixture' } : { project_name: 'Fixture', create: true }
      const result = await client.callTool({ name: tool.name, arguments: tool.name === 'quorum_list_projects' ? {} : args })
      assert(!result.isError, JSON.stringify(result))
      const payload = JSON.parse(result.content[0].text)
      assert.equal(payload._voiceos_glance.blocks.length,2)
    }
    assert.equal(commands.length,5)
    const invalid = await client.callTool({ name: 'quorum_submit_task', arguments: { instruction: '' } })
    assert(invalid.isError); assert.equal(commands.length,5)
  } finally { await client.close(); await bridge.close(); await rm(directory, { recursive: true, force: true }) }
})
