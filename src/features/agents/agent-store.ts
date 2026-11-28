/**
 * Saves registered agents to an ignored local file (default .local/agents.json).
 * Stores non-secret settings only. Kept separate from .local/connections.json,
 * whose format is owned by the connection configuration work.
 */
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { AccessMode, AgentProvider, RegistrationRecord } from './registration'
import { isLogoRef } from './logo.ts'

export interface AgentStoreFile {
  schemaVersion: 1
  agents: RegistrationRecord[]
}

const PROVIDERS: AgentProvider[] = ['claude', 'codex', 'gemini', 'local-model', 'custom-api']
const MODES: AccessMode[] = ['cli-subscription', 'cli-free', 'api-key', 'local-model']

export class AgentStoreError extends Error {}

function isRecord(value: unknown): value is RegistrationRecord {
  const r = value as Record<string, unknown>
  return (
    !!r &&
    typeof r === 'object' &&
    typeof r.agentId === 'string' &&
    r.agentId.length > 0 &&
    PROVIDERS.includes(r.provider as AgentProvider) &&
    MODES.includes(r.mode as AccessMode) &&
    typeof r.planConfirmed === 'boolean' &&
    typeof r.registeredAt === 'string' &&
    (r.displayName === undefined || (typeof r.displayName === 'string' && r.displayName.length <= 40)) &&
    (r.logo === undefined || isLogoRef(r.logo))
  )
}

/** Validates the whole file; a damaged file is reported, never silently replaced. */
export function parseAgentStore(text: string): AgentStoreFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new AgentStoreError('The agents file is not valid JSON. Fix or move it, then try again.')
  }
  const file = data as Partial<AgentStoreFile>
  if (!file || file.schemaVersion !== 1 || !Array.isArray(file.agents) || !file.agents.every(isRecord)) {
    throw new AgentStoreError('The agents file has an unexpected format. Fix or move it, then try again.')
  }
  return { schemaVersion: 1, agents: file.agents }
}

export class AgentStore {
  private readonly path: string

  constructor(path: string) {
    this.path = path
  }

  async list(): Promise<RegistrationRecord[]> {
    return (await this.read()).agents
  }

  /** Adds or replaces the record with the same agentId. */
  async save(record: RegistrationRecord): Promise<void> {
    if (!isRecord(record)) throw new AgentStoreError('Refusing to save an invalid registration record.')
    const file = await this.read()
    const agents = file.agents.filter((a) => a.agentId !== record.agentId)
    agents.push(record)
    await this.write({ schemaVersion: 1, agents })
  }

  async remove(agentId: string): Promise<boolean> {
    const file = await this.read()
    const agents = file.agents.filter((a) => a.agentId !== agentId)
    if (agents.length === file.agents.length) return false
    await this.write({ schemaVersion: 1, agents })
    return true
  }

  private async read(): Promise<AgentStoreFile> {
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') return { schemaVersion: 1, agents: [] }
      throw error
    }
    return parseAgentStore(text)
  }

  /** Writes a private temp file and renames it into place, so a crash never leaves a half-written file. */
  private async write(file: AgentStoreFile): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 })
    const temp = `${this.path}.${randomUUID()}.tmp`
    try {
      const handle = await open(temp, 'wx', 0o600)
      try {
        await handle.writeFile(JSON.stringify(file, null, 2) + '\n', 'utf8')
        await handle.sync()
      } finally {
        await handle.close()
      }
      await rename(temp, this.path)
    } catch (error) {
      await rm(temp, { force: true })
      throw error
    }
  }
}
