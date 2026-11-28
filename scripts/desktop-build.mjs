import { spawnSync } from 'node:child_process'
import { cp, mkdir, readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = fileURLToPath(new URL('../', import.meta.url))
const web = path.join(root, 'src/features/ui/web')
const run = (args, cwd = root, env = {}) => {
  const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { cwd, env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', ...env }, stdio: 'inherit', shell: false })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
run(['run', 'build'], web, { NEXT_PUBLIC_QUORUM_DESKTOP: '1' })
run(['run', 'build'], path.join(root, 'integrations/voiceos'))
const target = path.join(root, 'desktop/.stage/server')
await rm(target, { recursive: true, force: true })
await mkdir(target, { recursive: true })
const allowed = (source) => !source.split(path.sep).some((p) => p === '.local' || p === '.venv' || p === '.git' || p.startsWith('.env') || p.endsWith('.sqlite3') || p.endsWith('.log'))
await cp(path.join(web, '.next/standalone'), target, { recursive: true, dereference: true, filter: allowed })
const app = path.join(target, 'src/features/ui/web')
await cp(path.join(web, '.next/static'), path.join(app, '.next/static'), { recursive: true })
await cp(path.join(web, 'public'), path.join(app, 'public'), { recursive: true })
// Reject accidentally traced private state before it reaches an installer.
async function audit(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (!allowed(file)) throw new Error('Private state in desktop staging')
    if (entry.isDirectory()) await audit(file)
  }
}
await audit(target)
const sharp = createRequire(path.join(web, 'package.json'))('sharp')
await sharp(await readFile(path.join(root, 'desktop/mark.svg'))).png().toFile(path.join(root, 'desktop/.stage/icon.png'))
console.log('Quorum standalone runtime staged. No Node installation is needed on the receiving Mac.')
