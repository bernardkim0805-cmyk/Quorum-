import type { UserRequest } from '../../types'
import type { UIIntegration, UIOrchestrationView, UIRequestInput } from './contracts'

export interface UIIntegrationOptions {
  /** Called with every request the UI submits, so another feature (voice, orchestration) can pick it up. */
  onRequest?: (request: UserRequest) => void
  /** Overridable for tests. */
  now?: () => Date
  newId?: () => string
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

    async submitInput(input: UIRequestInput): Promise<UserRequest> {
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
        preferences: { preference: input.preference, maxParallelAgents },
        createdAt: now().toISOString(),
      }
      view?.renderRequest(request)
      options.onRequest?.(request)
      return request
    },
  }
}
