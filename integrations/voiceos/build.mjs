import { build } from 'esbuild'
import { mkdir, copyFile } from 'node:fs/promises'
const target = new URL('../../desktop/.stage/voiceos-integration/', import.meta.url)
await mkdir(target, { recursive: true })
await build({ entryPoints: [new URL('./server.mjs', import.meta.url).pathname], outfile: new URL('./server.cjs', target).pathname, bundle: true, platform: 'node', format: 'cjs', target: 'node22', logLevel: 'warning' })
for (const name of ['voiceos.integration.json', 'README.md']) await copyFile(new URL(name, import.meta.url), new URL(name, target))
console.log('Standalone Quorum VoiceOS integration built; no npm install is needed in VoiceOS.')
