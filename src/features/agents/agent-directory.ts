/**
 * What the UI shows for each registered agent: its name and the user's logo.
 * The UI caches logos by `logo.sha256`; a changed logo has a new hash, so the
 * cache never shows a stale image.
 */
import { DEFAULT_PROFILES } from './registration.ts'
import type { AccessMode, AgentProvider, RegistrationRecord } from './registration'
import type { LogoMimeType, LogoRef } from './logo'

export interface AgentDirectoryEntry {
  agentId: string
  displayName: string
  provider: AgentProvider
  mode: AccessMode
  /** Absent when the user gave no logo or the file is missing; show initials instead. */
  logo?: { sha256: string; mimeType: LogoMimeType; dataUrl: string }
}

export interface AgentRecordSource {
  list(): Promise<RegistrationRecord[]>
}

export interface LogoReader {
  dataUrl(ref: LogoRef): Promise<string>
}

const LABELS: Record<AgentProvider, string> = {
  claude: DEFAULT_PROFILES.claude.label,
  codex: DEFAULT_PROFILES.codex.label,
  gemini: DEFAULT_PROFILES.gemini.label,
  'local-model': DEFAULT_PROFILES.localModel.label,
  'custom-api': 'Custom API',
}

/**
 * Builds the directory. Pass `knownLogos` (hashes the UI already cached) to
 * skip re-sending those images; their entries keep `sha256` with an empty `dataUrl`.
 */
export async function buildAgentDirectory(
  records: AgentRecordSource,
  logos: LogoReader,
  knownLogos: ReadonlySet<string> = new Set(),
): Promise<AgentDirectoryEntry[]> {
  const entries: AgentDirectoryEntry[] = []
  for (const record of await records.list()) {
    const entry: AgentDirectoryEntry = {
      agentId: record.agentId,
      displayName: record.displayName ?? LABELS[record.provider],
      provider: record.provider,
      mode: record.mode,
    }
    if (record.logo) {
      try {
        const dataUrl = knownLogos.has(record.logo.sha256) ? '' : await logos.dataUrl(record.logo)
        entry.logo = { sha256: record.logo.sha256, mimeType: record.logo.mimeType, dataUrl }
      } catch {
        // Missing or damaged file: fall back to initials.
      }
    }
    entries.push(entry)
  }
  return entries
}

/** Initials for agents without a logo, for example "Gemini" → "G", "My Claude" → "MC". */
export function initialsFor(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter(Boolean)
  return (words.length > 1 ? words.slice(0, 2).map((w) => w[0]) : [words[0]?.[0] ?? '?']).join('').toUpperCase()
}

/** Changes an agent's name or logo after registration. */
export async function updateAgentIdentity(
  store: AgentRecordSource & { save(record: RegistrationRecord): Promise<void> },
  logos: { save(bytes: Uint8Array): Promise<LogoRef> },
  agentId: string,
  change: { displayName?: string | null; logo?: Uint8Array | null },
): Promise<RegistrationRecord> {
  const record = (await store.list()).find((r) => r.agentId === agentId)
  if (!record) throw new Error(`No registered agent named ${agentId}.`)
  const next: RegistrationRecord = { ...record }
  if (change.displayName === null) delete next.displayName
  else if (change.displayName !== undefined) {
    const name = change.displayName.trim().slice(0, 40)
    if (name) next.displayName = name
    else delete next.displayName
  }
  if (change.logo === null) delete next.logo
  else if (change.logo) next.logo = await logos.save(change.logo)
  await store.save(next)
  return next
}
