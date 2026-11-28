/**
 * PROPOSAL — not coordinated. Do not import from feature code until agreed.
 * See docs/plans/connection-adapters.md. Config shape is owned by api-connections.md.
 */

export type ConnectionKind = 'http' | 'mcp-stdio' | 'mcp-http' | 'cli-agent' | 'local-model'

// Access modes and agent registration are implemented in src/features/agents/registration.ts.

export type AuthSpec =
  | { type: 'none' }
  | { type: 'bearer'; credentialEnv: string }
  | { type: 'header'; headerName: string; credentialEnv: string }
  | { type: 'query'; paramName: string; credentialEnv: string; allowQueryCredential: true }

export interface ConnectionPermissions {
  /** HTTP operation IDs or MCP tool names; empty means nothing is invocable. */
  allowed: string[]
  allowWrites: boolean
  allowedHosts: string[]
}

/** Per-connection limits. No retry count: adapters make one try per call; the routing engine owns retries. */
export interface InvocationLimits {
  connectTimeoutMs: number
  totalTimeoutMs: number
  idleTimeoutMs: number
  maxResponseBytes: number
  maxConcurrency: number
}

/** Public metadata only: no URLs, commands, headers, or secrets. */
export interface ConnectionDescriptor {
  id: string
  kind: ConnectionKind
  enabled: boolean
  capabilities: string[]
}

export interface OperationDescriptor {
  name: string
  readOnly: boolean
  idempotent: boolean
  inputSchema?: Record<string, unknown>
}

/** Resolves only names referenced by the connection; undefined means fail closed. */
export interface SecretResolver {
  resolve(envName: string): string | undefined
}

export interface InvocationRequest {
  invocationId: string
  operation: string
  input: unknown
  idempotencyKey?: string
  correlation: { requestId: string; runId: string; workItemId?: string }
}

export type AdapterErrorCategory =
  | 'config_invalid'
  | 'credential_missing'
  | 'not_allowed'
  | 'auth_failed'
  | 'permission_denied'
  | 'rate_limited'
  | 'timeout'
  | 'network'
  | 'provider_error'
  | 'invalid_response'
  | 'response_too_large'
  | 'unknown_outcome'

export interface AdapterError {
  category: AdapterErrorCategory
  retryable: boolean
  httpStatus?: number
  retryAfterMs?: number
  /** Fixed template plus safe identifiers; never provider bodies, URLs, or headers. */
  message: string
}

export interface UsageReport {
  inputTokens: number | null
  outputTokens: number | null
  provenance: 'provider-reported' | 'unavailable'
}

export type InvocationOutcome =
  | { status: 'succeeded'; output: unknown; usage: UsageReport }
  | { status: 'failed'; error: AdapterError; usage: UsageReport }
  | { status: 'cancelled'; usage: UsageReport }

export interface ConnectionHandle {
  describe(): ConnectionDescriptor
  listOperations(): Promise<OperationDescriptor[]>
  invoke(request: InvocationRequest, signal: AbortSignal): Promise<InvocationOutcome>
  close(): Promise<void>
}

export interface ConnectionAdapter<Config = unknown> {
  readonly kind: ConnectionKind
  /** Validates without network or process activity. */
  validate(config: unknown): { ok: true; config: Config } | { ok: false; errors: string[] }
  open(config: Config, secrets: SecretResolver, telemetry: AttemptTelemetrySink): Promise<ConnectionHandle>
}

/** One outbound try. Proposal for the evaluator boundary; field names to reconcile with Codex. */
export interface AttemptRecord {
  attemptId: string
  attemptNumber: number
  requestId: string
  runId: string
  workItemId?: string
  connectionId: string
  operation: string
  startedAt: string
  elapsedMs: number
  status: 'succeeded' | 'failed' | 'cancelled'
  failureCategory: AdapterErrorCategory | null
  retryable: boolean
  httpStatus?: number
  usage: UsageReport
}

/** Must not throw or block the call path; consumers deduplicate by attemptId. */
export interface AttemptTelemetrySink {
  emit(record: AttemptRecord): void
}
