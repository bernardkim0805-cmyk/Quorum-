/**
 * Agent registration: detect how an agent can be reached, ask only what
 * detection cannot answer, and choose an access mode.
 *
 * Every side effect (process checks, network, prompts, storage) is injected,
 * so this module stays provider-independent and runs without Node typings.
 * Plan: docs/plans/connection-adapters.md#agent-registration-and-mode-selection
 */

import type { LogoRef } from './logo'

export type AgentProvider = 'claude' | 'codex' | 'gemini' | 'local-model' | 'custom-api'

export type AccessMode = 'cli-subscription' | 'cli-free' | 'api-key' | 'local-model'

export type DeclaredPlan = 'free' | 'paid-subscription' | 'api-key' | 'not-sure'

export interface ProviderProfile {
  provider: AgentProvider
  label: string
  /** Executable name for CLI agents. */
  cliCommand?: string
  /** Quorum-specific env name in .env.local; undefined when no key is required. */
  apiKeyEnv?: string
  /** Whether the provider's free plan includes CLI use. `unknown` leads to a consented test. */
  freeTierCli: 'yes' | 'no' | 'unknown'
}

/**
 * Defaults. Key names are Quorum-specific on purpose: a provider CLI that finds
 * its standard key variable (for example ANTHROPIC_API_KEY) may bill the API
 * instead of the user's subscription.
 * Free-tier facts change; re-check before release (see plan).
 */
export const DEFAULT_PROFILES = {
  claude: { provider: 'claude', label: 'Claude Code', cliCommand: 'claude', apiKeyEnv: 'QUORUM_ANTHROPIC_API_KEY', freeTierCli: 'no' },
  codex: { provider: 'codex', label: 'Codex', cliCommand: 'codex', apiKeyEnv: 'QUORUM_OPENAI_API_KEY', freeTierCli: 'unknown' },
  gemini: { provider: 'gemini', label: 'Gemini', cliCommand: 'gemini', apiKeyEnv: 'QUORUM_GEMINI_API_KEY', freeTierCli: 'unknown' },
  localModel: { provider: 'local-model', label: 'Local model', freeTierCli: 'no' },
} as const satisfies Record<string, ProviderProfile>

/** `null` means not applicable or could not be determined. */
export interface AccessDetection {
  cliInstalled: boolean | null
  cliSignedIn: boolean | null
  apiKeyConfigured: boolean
  localModelReachable: boolean | null
}

/** Read-only probes. None may send a task or spend credits. */
export interface DetectionProbes {
  commandExists(command: string): Promise<boolean>
  cliSignedIn(profile: ProviderProfile, signal: AbortSignal): Promise<boolean | null>
  hasSecret(envName: string): boolean
  localModelReachable(signal: AbortSignal): Promise<boolean>
}

export interface ModeSelection {
  mode: AccessMode
  /** False when the plan was inferred; limits then default to the most restrictive. */
  planConfirmed: boolean
  costSummary: string
  /** Paid modes need explicit acknowledgment and are never chosen silently. */
  requiresConsent: boolean
}

export type SelectionOutcome =
  | { kind: 'selected'; selection: ModeSelection }
  | { kind: 'ask-plan'; options: DeclaredPlan[] }
  | { kind: 'needs-test'; mode: AccessMode }
  | { kind: 'unavailable'; reason: string; suggestions: AccessMode[] }

const PLAN_OPTIONS: DeclaredPlan[] = ['free', 'paid-subscription', 'api-key', 'not-sure']

const COST: Record<AccessMode, string> = {
  'cli-subscription': 'Included in your subscription, within its usage limits.',
  'cli-free': "Free, within the provider's free-tier limits.",
  'api-key': 'Billed per token to your API key.',
  'local-model': 'Free. Runs on this computer.',
}

/** A user-configured API's pricing is unknown to Quorum; never claim per-token billing for it. */
const CUSTOM_API_COST = 'Cost depends on this API. Quorum shows charges only when the API reports them.'

export function selection(mode: AccessMode, planConfirmed = true, costSummary: string = COST[mode]): SelectionOutcome {
  return { kind: 'selected', selection: { mode, planConfirmed, costSummary, requiresConsent: mode === 'api-key' } }
}

function unavailable(reason: string, suggestions: AccessMode[] = []): SelectionOutcome {
  return { kind: 'unavailable', reason, suggestions }
}

export async function detectAccess(profile: ProviderProfile, probes: DetectionProbes, signal: AbortSignal): Promise<AccessDetection> {
  const apiKeyConfigured = profile.apiKeyEnv ? probes.hasSecret(profile.apiKeyEnv) : false
  if (profile.provider === 'local-model') {
    return { cliInstalled: null, cliSignedIn: null, apiKeyConfigured, localModelReachable: await probes.localModelReachable(signal) }
  }
  if (!profile.cliCommand) {
    return { cliInstalled: null, cliSignedIn: null, apiKeyConfigured, localModelReachable: null }
  }
  const cliInstalled = await probes.commandExists(profile.cliCommand)
  const cliSignedIn = cliInstalled ? await probes.cliSignedIn(profile, signal) : false
  return { cliInstalled, cliSignedIn, apiKeyConfigured, localModelReachable: null }
}

/** Pure decision: what to do next given detection and, optionally, the user's answer. */
export function selectAccessMode(profile: ProviderProfile, detection: AccessDetection, declared?: DeclaredPlan): SelectionOutcome {
  if (profile.provider === 'local-model') {
    return detection.localModelReachable
      ? selection('local-model')
      : unavailable('No local model server is reachable. Start it, then register again.')
  }

  if (profile.provider === 'custom-api') {
    if (!profile.apiKeyEnv || detection.apiKeyConfigured) return selection('api-key', true, CUSTOM_API_COST)
    return unavailable(`Add ${profile.apiKeyEnv} to .env.local, then register again.`)
  }

  const signedIn = detection.cliSignedIn === true
  const keyHint = profile.apiKeyEnv ? ` or add ${profile.apiKeyEnv} to .env.local` : ''

  if (declared === undefined) {
    // CLI sign-in cannot tell free, paid, or API-billed accounts apart; a key alone is unambiguous.
    if (!detection.cliInstalled && detection.apiKeyConfigured) return selection('api-key')
    return { kind: 'ask-plan', options: PLAN_OPTIONS }
  }

  switch (declared) {
    case 'paid-subscription':
      if (signedIn) return selection('cli-subscription')
      return unavailable(
        detection.cliInstalled
          ? `Sign in to ${profile.cliCommand} with your paid account, then register again.`
          : `Install ${profile.cliCommand} and sign in, then register again.`,
      )

    case 'free':
      if (profile.freeTierCli === 'no') {
        return unavailable(`The free ${profile.label} plan does not include CLI use.`, ['local-model'])
      }
      if (!signedIn) {
        return unavailable(`Install ${profile.cliCommand} and sign in with your free account, then register again.`, ['local-model'])
      }
      return profile.freeTierCli === 'yes' ? selection('cli-free') : { kind: 'needs-test', mode: 'cli-free' }

    case 'api-key':
      return detection.apiKeyConfigured ? selection('api-key') : unavailable(`Add ${profile.apiKeyEnv} to .env.local, then register again.`)

    case 'not-sure':
      // A successful test proves access, not the plan, so assume free-tier limits.
      if (signedIn) return { kind: 'needs-test', mode: 'cli-free' }
      if (detection.apiKeyConfigured) return selection('api-key')
      return unavailable(`Nothing is set up for ${profile.label} yet. Install ${profile.cliCommand} and sign in${keyHint}.`, ['local-model'])
  }
}

/** Whether a mode the user switched to at confirmation is usable right now. */
export function isModeAvailable(profile: ProviderProfile, detection: AccessDetection, mode: AccessMode): boolean {
  switch (mode) {
    case 'local-model':
      return profile.provider === 'local-model' && detection.localModelReachable === true
    case 'api-key':
      return profile.provider !== 'local-model' && (detection.apiKeyConfigured || (profile.provider === 'custom-api' && !profile.apiKeyEnv))
    case 'cli-subscription':
      return detection.cliSignedIn === true
    case 'cli-free':
      return detection.cliSignedIn === true && profile.freeTierCli !== 'no'
  }
}

export interface RegistrationRecord {
  agentId: string
  provider: AgentProvider
  mode: AccessMode
  planConfirmed: boolean
  registeredAt: string
  /** Name shown in the UI, chosen by the user (for example "Gemini" or "My Claude"). */
  displayName?: string
  /** User-supplied logo; the image lives in the logo store. */
  logo?: LogoRef
}

/** What the user chose to show for this agent. Both parts are optional. */
export interface AgentIdentity {
  displayName?: string
  /** Raw image bytes (PNG, JPEG, WebP, or SVG). Validated before saving. */
  logo?: Uint8Array
}

/** Saves a validated logo; see LogoStore in logo.ts. Throws a LogoError on invalid images. */
export interface LogoSaver {
  save(bytes: Uint8Array): Promise<LogoRef>
}

/** User interaction and persistence, supplied by the UI or CLI layer. `null` answers mean cancel. */
export interface RegistrationIO {
  askPlan(profile: ProviderProfile, detection: AccessDetection, options: DeclaredPlan[]): Promise<DeclaredPlan | null>
  /** Asks permission for one minimal request; must not send anything if declined. */
  approveTestRequest(profile: ProviderProfile): Promise<boolean>
  runTestRequest(profile: ProviderProfile, mode: AccessMode, signal: AbortSignal): Promise<boolean>
  /** Shows the selection; the user may accept, switch to another mode, or cancel. */
  confirm(profile: ProviderProfile, selected: ModeSelection): Promise<{ mode: AccessMode; consentGiven: boolean } | null>
  /** Optional: asks for a display name and logo. Returning null skips both. */
  describeAgent?(profile: ProviderProfile): Promise<AgentIdentity | null>
  /** Saves non-secret settings only (for example to .local/connections.json). */
  save(record: RegistrationRecord): Promise<void>
}

export type RegistrationResult =
  /** `logoError` is set when the agent was registered but its logo was rejected. */
  | { status: 'registered'; record: RegistrationRecord; logoError?: { code: string; message: string } }
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: string; suggestions: AccessMode[] }

export async function registerAgent(
  input: { agentId: string; profile: ProviderProfile; logos?: LogoSaver },
  probes: DetectionProbes,
  io: RegistrationIO,
  signal: AbortSignal,
  now: () => Date = () => new Date(),
): Promise<RegistrationResult> {
  const { agentId, profile } = input
  const detection = await detectAccess(profile, probes, signal)
  if (signal.aborted) return { status: 'cancelled' }

  let outcome = selectAccessMode(profile, detection)
  if (outcome.kind === 'ask-plan') {
    const declared = await io.askPlan(profile, detection, outcome.options)
    if (declared === null || signal.aborted) return { status: 'cancelled' }
    outcome = selectAccessMode(profile, detection, declared)
  }

  if (outcome.kind === 'needs-test') {
    if (!(await io.approveTestRequest(profile)) || signal.aborted) return { status: 'cancelled' }
    if (!(await io.runTestRequest(profile, outcome.mode, signal))) {
      return { status: 'unavailable', reason: `The test request to ${profile.label} did not succeed.`, suggestions: ['local-model'] }
    }
    outcome = selection(outcome.mode, false)
  }

  if (outcome.kind === 'unavailable') return { status: 'unavailable', reason: outcome.reason, suggestions: outcome.suggestions }
  if (outcome.kind !== 'selected') return { status: 'cancelled' }

  const answer = await io.confirm(profile, outcome.selection)
  if (answer === null || signal.aborted) return { status: 'cancelled' }

  const switched = answer.mode !== outcome.selection.mode
  if (switched && !isModeAvailable(profile, detection, answer.mode)) {
    return { status: 'unavailable', reason: `${answer.mode} is not set up for ${profile.label}.`, suggestions: [] }
  }
  if (answer.mode === 'api-key' && !answer.consentGiven) return { status: 'cancelled' }

  const record: RegistrationRecord = {
    agentId,
    provider: profile.provider,
    mode: answer.mode,
    planConfirmed: switched ? true : outcome.selection.planConfirmed,
    registeredAt: now().toISOString(),
  }

  // A bad logo never blocks registration: the agent is saved without it and the UI says why.
  let logoError: { code: string; message: string } | undefined
  const identity = io.describeAgent ? await io.describeAgent(profile) : null
  if (signal.aborted) return { status: 'cancelled' }
  const displayName = identity?.displayName?.trim().slice(0, 40)
  if (displayName) record.displayName = displayName
  if (identity?.logo) {
    if (!input.logos) {
      logoError = { code: 'unavailable', message: 'Logos cannot be saved here.' }
    } else {
      try {
        record.logo = await input.logos.save(identity.logo)
      } catch (error) {
        const e = error as { code?: unknown; message?: unknown }
        logoError =
          typeof e.code === 'string' && typeof e.message === 'string'
            ? { code: e.code, message: e.message }
            : { code: 'internal', message: 'The logo could not be saved.' }
      }
    }
  }

  await io.save(record)
  return logoError ? { status: 'registered', record, logoError } : { status: 'registered', record }
}

export type RuntimeProblem = 'usage-limit' | 'auth-expired'

export interface FallbackOption {
  action: 'wait' | 're-register' | 'switch'
  mode?: AccessMode
  requiresConsent: boolean
}

/**
 * What to offer when a registered agent stops working. The agent is always
 * paused first; nothing here switches modes automatically.
 */
export function fallbackOptions(record: RegistrationRecord, problem: RuntimeProblem, detection: AccessDetection): FallbackOption[] {
  if (problem === 'auth-expired') return [{ action: 're-register', requiresConsent: false }]
  const options: FallbackOption[] = [{ action: 'wait', requiresConsent: false }]
  if (record.mode !== 'local-model') options.push({ action: 'switch', mode: 'local-model', requiresConsent: false })
  if (record.mode !== 'api-key' && detection.apiKeyConfigured) options.push({ action: 'switch', mode: 'api-key', requiresConsent: true })
  return options
}
