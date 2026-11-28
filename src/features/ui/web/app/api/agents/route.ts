// Finds the AIs available on this computer. Read-only, in the spirit of Bernard's registration probes
// (bernard/claude src/features/agents/node-probes.ts): it looks for installed apps and asks a local
// Ollama for its models. It never runs an AI, sends a task, reads credentials, or spends anything.
import { access, readdir } from 'node:fs/promises'
import { constants } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { connection } from 'next/server'

export interface DetectedTool {
  provider: 'claude' | 'codex' | 'gemini-cli'
  found: boolean
  /** Where it came from, in words (never a file path). */
  via?: string
  version?: string
}

export interface Detection {
  scannedAt: string
  tools: DetectedTool[]
  ollama: { running: boolean; models: string[] }
}

const HOME = homedir()
// The dev server's PATH can be shorter than a login shell's, so check the usual install folders too.
const SEARCH_DIRS = [
  ...(process.env.PATH ?? '').split(path.delimiter),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  path.join(HOME, '.local/bin'),
  path.join(HOME, '.npm-global/bin'),
  path.join(HOME, '.bun/bin'),
  path.join(HOME, '.claude/local'),
].filter(Boolean)

async function isExecutable(file: string) {
  try {
    await access(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

async function onPath(command: string) {
  for (const dir of SEARCH_DIRS) if (await isExecutable(path.join(dir, command))) return true
  return false
}

/** Claude Code bundled with the Claude desktop app: .../Claude/claude-code/<version>/<build>/claude.app */
async function bundledClaudeCode(): Promise<string | null> {
  const root = path.join(HOME, 'Library/Application Support/Claude/claude-code')
  try {
    const versions = (await readdir(root)).filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(compareVersions).reverse()
    for (const v of versions) {
      for (const build of await readdir(path.join(root, v))) {
        if (await isExecutable(path.join(root, v, build, 'claude.app/Contents/MacOS/claude'))) return v
      }
    }
  } catch {
    // not installed
  }
  return null
}

function compareVersions(a: string, b: string) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i]
  return 0
}

/** Ollama on loopback only, the same rule main's local-model dispatch follows. */
async function ollama(): Promise<Detection['ollama']> {
  try {
    const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(1500) })
    if (!res.ok) return { running: false, models: [] }
    const body = (await res.json()) as { models?: Array<{ name?: string }> }
    const models = (body.models ?? []).map((m) => (m.name ?? '').replace(/:latest$/, '')).filter(Boolean)
    return { running: true, models }
  } catch {
    return { running: false, models: [] }
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

export async function GET(request: Request) {
  await connection()
  // What's installed on this computer is only for this computer's own browser.
  const host = new URL(request.url).hostname
  if (!LOCAL_HOSTS.has(host)) return Response.json({ error: 'Only available on this computer.' }, { status: 403 })

  const [claudeOnPath, bundled, codex, geminiCli, local] = await Promise.all([
    onPath('claude'),
    bundledClaudeCode(),
    onPath('codex'),
    onPath('gemini'),
    ollama(),
  ])

  const detection: Detection = {
    scannedAt: new Date().toISOString(),
    tools: [
      claudeOnPath
        ? { provider: 'claude', found: true, via: 'Claude Code command' }
        : bundled
          ? { provider: 'claude', found: true, via: 'the Claude app', version: bundled }
          : { provider: 'claude', found: false },
      { provider: 'codex', found: codex, ...(codex ? { via: 'Codex command' } : {}) },
      { provider: 'gemini-cli', found: geminiCli, ...(geminiCli ? { via: 'Gemini command' } : {}) },
    ],
    ollama: local,
  }
  return Response.json(detection, { headers: { 'Cache-Control': 'no-store' } })
}
