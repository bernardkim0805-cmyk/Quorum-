import type { OrchestrationTradeoff, UserRequest } from '../../types'
import type { UIIntegration, UIOrchestrationView, UIRequestInput } from './contracts'

export interface UIIntegrationOptions {
  /** Called with every request the UI submits, so another feature (voice, orchestration) can pick it up. */
  onRequest?: (request: UserRequest) => void
  /** Overridable for tests. */
  now?: () => Date
  newId?: () => string
}

/**
 * What the request bar submits: the contract's input plus the optional quality / efficiency
 * weights from main's shared types. Extra fields keep `UIRequestInput` unchanged for other features.
 */
export interface UIRequestDraft extends UIRequestInput {
  tradeoff?: OrchestrationTradeoff
}

const defaultId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`

/**
 * Framework-free implementation of the UI contract.
 * The React app in ./web mounts a view into this; other features only ever see `UIIntegration`.
 */
export function createUIIntegration(options: UIIntegrationOptions = {}): UIIntegration {
  const now = options.now ?? (() => new Date())
  const newId = options.newId ?? defaultId
  let view: UIOrchestrationView | null = null

  return {
    async mount(next: UIOrchestrationView): Promise<void> {
      view = next
    },

    unmount(): void {
      view = null
    },

    async submitInput(input: UIRequestDraft): Promise<UserRequest> {
      const text = input.text.trim()
      if (!text) {
        const error = new Error('Say or type what you need help with first.')
        view?.renderError(error)
        throw error
      }
      const maxParallelAgents = Math.max(1, Math.min(8, Math.round(input.maxParallelAgents)))
      const request: UserRequest = {
        id: newId(),
        text,
        source: 'text',
        preferences: {
          preference: input.preference,
          maxParallelAgents,
          ...(input.tradeoff ? { tradeoff: input.tradeoff } : {}),
        },
        createdAt: now().toISOString(),
      }
      view?.renderRequest(request)
      options.onRequest?.(request)
      return request
    },
  }
}

// ---------- plugging into main's integration host (src/integration) ----------

/**
 * One submission for the host. Same shape as `Submission` in src/integration/contracts.ts
 * (declared here structurally, so this feature still depends only on the shared types).
 */
export interface UISubmission {
  request: UserRequest
  context?: { transcript?: string }
}

/** Structurally a `RequestSource` from src/integration/contracts.ts. */
export interface UIRequestSource {
  onSubmission(listener: (submission: UISubmission) => void): () => void
}

/**
 * The UI as one of the host's request sources, as src/integration/README.md describes:
 * `createUIIntegration({ onRequest })` wrapped so each typed request reaches `host.connect`.
 *
 *   const { integration, source } = createUIRequestSource()
 *   host.connect({ requests: [source] })
 */
export function createUIRequestSource(options: UIIntegrationOptions = {}): { integration: UIIntegration; source: UIRequestSource } {
  const listeners = new Set<(submission: UISubmission) => void>()
  const integration = createUIIntegration({
    ...options,
    onRequest: (request) => {
      options.onRequest?.(request)
      // Typed requests carry their text as the transcript; VoiceOS captures add selection and files.
      for (const listener of listeners) listener({ request, context: { transcript: request.text } })
    },
  })
  return {
    integration,
    source: {
      onSubmission(listener) {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
    },
  }
}
