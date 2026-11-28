// Applies what /api/agents found on this computer to the agent registry, replacing the sample
// statuses with real ones. Missing tools become "can't connect" with a reason the user can act on.
import type { Detection } from '@/app/api/agents/route'
import { CONNECTION_PROBLEMS, CONNECT_OPTIONS, KEYS_ADDED, REGISTERED, REGISTRATIONS, connectAgent, displayName } from './bernard'

export type { Detection }

export interface DetectionSummary {
  scannedAt: string
  found: string[]
  missing: string[]
}

export async function scanThisComputer(): Promise<Detection> {
  const res = await fetch('/api/agents', { cache: 'no-store' })
  if (!res.ok) throw new Error('Couldn’t check this computer for AIs.')
  return (await res.json()) as Detection
}

export function applyDetection(d: Detection): DetectionSummary {
  const found: string[] = []
  const missing: string[] = []
  const tool = (p: string) => d.tools.find((t) => t.provider === p)

  // CLI agents: available only if the app is actually installed here.
  const claude = tool('claude')
  for (const [agentId, label, t] of [
    ['claude-code', 'Claude Code', claude],
    ['codex', 'Codex', tool('codex')],
  ] as const) {
    if (!REGISTRATIONS[agentId]) continue
    if (t?.found) {
      CONNECTION_PROBLEMS.delete(agentId)
      REGISTRATIONS[agentId].planConfirmed = false // sign-in and plan aren't checked by a read-only scan
      found.push(`${label}${t.version ? ` ${t.version}` : ''}${t.via ? ` (${t.via})` : ''}`)
    } else {
      CONNECTION_PROBLEMS.set(agentId, `${label} isn’t installed on this computer.`)
      missing.push(label)
    }
  }

  // Local models: every model Ollama has becomes an agent; registered ones Ollama lacks can't connect.
  const localOption = CONNECT_OPTIONS.find((o) => o.provider === 'local-model')!
  if (d.ollama.running) {
    for (const m of d.ollama.models) connectAgent(localOption, 'local-model', m)
    found.push(`Ollama (${d.ollama.models.length ? d.ollama.models.join(', ') : 'no models yet'})`)
  } else {
    missing.push('Ollama')
  }
  for (const a of REGISTERED) {
    if (a.provider !== 'local-model') continue
    if (!d.ollama.running) CONNECTION_PROBLEMS.set(a.agentId, 'Ollama isn’t running on this computer.')
    else if (!d.ollama.models.includes(a.model ?? '')) CONNECTION_PROBLEMS.set(a.agentId, `Ollama doesn’t have ${a.model}. Pull it, then scan again.`)
  }

  // API agents can't be found by looking; they work once a key is added in Connect an AI.
  for (const a of REGISTERED) {
    if (a.provider !== 'custom-api' || KEYS_ADDED.has(a.agentId)) continue
    CONNECTION_PROBLEMS.set(a.agentId, `Add an API key to use ${displayName(a)}.`)
  }

  return { scannedAt: d.scannedAt, found, missing }
}
