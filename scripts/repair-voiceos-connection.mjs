import { readFile, writeFile, mkdir, copyFile, rename } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

const root = fileURLToPath(new URL('../', import.meta.url))
const voiceData = path.join(homedir(), 'Library/Application Support/VoiceOS')
const configPath = path.join(voiceData, 'config.json')
const config = JSON.parse(await readFile(configPath, 'utf8'))
const candidates = (config.installedIntegrations ?? []).filter((item) => item.manifest?.id === 'com.voiceos.generated.local-app')
if (candidates.length !== 1) throw new Error('Expected one generated Local App integration; no files changed.')
const installed = candidates[0]
const folder = path.resolve(installed.dirPath)
if (!folder.startsWith(path.join(voiceData, 'custom-mcps') + path.sep)) throw new Error('Unexpected integration folder; no files changed.')
const originalManifest = JSON.parse(await readFile(path.join(folder, 'voiceos.integration.json'), 'utf8'))
const originalServer = await readFile(path.join(folder, 'server.ts'), 'utf8')
if (originalManifest.name !== 'Local App' || !originalServer.includes('127.0.0.1:19874') || !originalManifest.tools?.some((tool) => tool.name === 'execute_action')) throw new Error('This is not the generated Quorum stub; no files changed.')
const serverRecord = (config.customMcpServers ?? []).find((item) => item.id === installed.serverId || item.integrationId === installed.manifest.id)
if (!serverRecord) throw new Error('Registered MCP server not found; no files changed.')
const bundle = path.join(root, 'desktop/.stage/voiceos-integration/server.cjs')
await readFile(bundle)

const backup = path.join(voiceData, 'quorum-repair-backups', String(Date.now()))
await mkdir(backup, { recursive: true, mode: 0o700 })
await writeFile(path.join(backup, 'integration-records.json'), JSON.stringify({ installed, serverRecord }), { mode: 0o600 })
for (const name of ['voiceos.integration.json', 'server.ts']) await copyFile(path.join(folder, name), path.join(backup, name))

const template = JSON.parse(await readFile(path.join(root, 'integrations/voiceos/voiceos.integration.json'), 'utf8'))
const manifest = { ...template, id: originalManifest.id, version: '1.0.1', runtime: originalManifest.runtime, publisher: originalManifest.publisher ?? template.publisher }
// Preserve the host-generated launcher. It still runs server.ts, which now loads
// the self-contained, bounded Quorum MCP implementation instead of the stub.
await copyFile(bundle, path.join(folder, 'quorum-server.cjs'))
await writeFile(path.join(folder, 'server.ts'), 'import "./quorum-server.cjs";\n', { mode: 0o600 })
await writeFile(path.join(folder, 'voiceos.integration.json'), JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 })
installed.manifest = manifest
serverRecord.name = 'Quorum'
// Keep existing registration IDs, owner, login state, launch command, and other
// applications. Only this integration's metadata and implementation change.
const temporary = configPath + '.' + randomUUID() + '.tmp'
await writeFile(temporary, JSON.stringify(config, null, 2), { mode: 0o600 })
await rename(temporary, configPath)
console.log(JSON.stringify({ repaired: true, name: manifest.name, tools: manifest.tools.map((tool) => tool.name), preservedLauncher: true }))
