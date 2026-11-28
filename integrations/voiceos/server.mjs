import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { callQuorum } from './bridge-client.mjs'
import manifest from './voiceos.integration.json' with { type: 'json' }

async function main() {
  const server = new McpServer({ name: 'quorum', version: manifest.version })
  const target = { project_name: z.string().max(120).optional(), task_id: z.string().max(80).optional() }
  const schemas = {
    quorum_open_project: { project_name: z.string().max(120).optional(), create: z.boolean().optional() },
    quorum_submit_task: { instruction: z.string().trim().min(1).max(12000), project_name: z.string().max(120).optional(), selected_text: z.string().max(4000).optional(), quality_percent: z.number().min(0).max(100).optional() },
    quorum_list_projects: {},
    quorum_task_status: target,
    quorum_cancel_task: target,
  }
  for (const tool of manifest.tools) {
    server.registerTool(tool.name, { title: tool.title, description: tool.description, inputSchema: schemas[tool.name], annotations: tool.annotations }, async (args) => {
      try {
        const result = await callQuorum(tool.name, args)
        return { content: [{ type: 'text', text: JSON.stringify({ ...result, _voiceos_glance: { blocks: [{ type: 'header', title: 'Quorum', icon: 'folder', trailing: String(result.status ?? 'Connected').slice(0,40) }, { type: 'keyValue', pairs: [['Result', String(result.message ?? 'Quorum is connected.').slice(0,160)]] }] } }) }] }
      } catch (error) { return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : 'Quorum command failed.' }] } }
    })
  }
  await server.connect(new StdioServerTransport())
}
main().catch(() => { console.error('Quorum MCP server could not start. Reinstall the integration.'); process.exitCode = 1 })
