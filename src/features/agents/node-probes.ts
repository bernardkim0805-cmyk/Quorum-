/**
 * Real, read-only detection probes for agent registration (macOS/Linux).
 * Nothing here sends a task, spends credits, or logs command output.
 */
import { execFile } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import type { DetectionProbes, ProviderProfile } from './registration'

/**
 * Sign-in status commands. Exit 0 = signed in, 1 = signed out; anything else
 * (other codes, timeouts, missing output) is reported as unknown.
 * Sourced from third-party references; re-verify against the installed CLI.
 */
export const SIGN_IN_STATUS_ARGS: Record<string, string[]> = {
  claude: ['auth', 'status'],
  codex: ['login', 'status'],
}

/**
 * Only these variables reach CLI child processes. Provider key variables are
 * deliberately excluded so a status check reflects the CLI's own sign-in, not
 * an API key that happens to be in the environment.
 */
const CHILD_ENV_ALLOWLIST = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'XDG_CONFIG_HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME']

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

export interface NodeProbeOptions {
  env: Record<string, string | undefined>
  /** Base URL of the local model server, for example http://127.0.0.1:11434. */
  localModelUrl?: string
  timeoutMs?: number
}

export function childEnv(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of CHILD_ENV_ALLOWLIST) {
    const value = env[key]
    if (value !== undefined) out[key] = value
  }
  return out
}

/** Accepts only http(s) URLs on a loopback host, so "local" never means remote. */
export function loopbackUrl(raw: string | undefined): URL | null {
  if (!raw) return null
  try {
    const url = new URL(raw)
    return (url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK_HOSTS.has(url.hostname) ? url : null
  } catch {
    return null
  }
}

export function createNodeProbes(options: NodeProbeOptions): DetectionProbes {
  const timeoutMs = options.timeoutMs ?? 5000
  const env = options.env

  async function findExecutable(command: string): Promise<string | null> {
    if (command.includes('/')) return null // bare names only; paths are not looked up
    for (const dir of (env.PATH ?? '').split(delimiter)) {
      if (!dir) continue
      const candidate = join(dir, command)
      try {
        await access(candidate, constants.X_OK)
        return candidate
      } catch {
        // keep looking
      }
    }
    return null
  }

  return {
    async commandExists(command) {
      return (await findExecutable(command)) !== null
    },

    async cliSignedIn(profile: ProviderProfile, signal) {
      const args = profile.cliCommand ? SIGN_IN_STATUS_ARGS[profile.cliCommand] : undefined
      const file = profile.cliCommand ? await findExecutable(profile.cliCommand) : null
      if (!args || !file || signal.aborted) return null
      return new Promise<boolean | null>((resolve) => {
        execFile(file, args, { env: childEnv(env), timeout: timeoutMs, signal, windowsHide: true, maxBuffer: 64 * 1024 }, (error) => {
          if (!error) return resolve(true)
          const code = (error as { code?: unknown }).code
          resolve(code === 1 ? false : null)
        })
      })
    },

    hasSecret(envName) {
      return (env[envName] ?? '').trim().length > 0
    },

    async localModelReachable(signal) {
      const base = loopbackUrl(options.localModelUrl)
      if (!base) return false
      try {
        const response = await fetch(new URL('/api/version', base), {
          signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
          redirect: 'error',
        })
        if (!response.ok) return false
        const body = (await response.json()) as { version?: unknown }
        return typeof body.version === 'string'
      } catch {
        return false
      }
    },
  }
}
