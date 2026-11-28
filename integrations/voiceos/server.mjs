import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createQuorumServer } from './mcp-service.mjs'
createQuorumServer().connect(new StdioServerTransport()).catch(() => { console.error('Quorum MCP server could not start. Reinstall the integration.'); process.exitCode = 1 })
