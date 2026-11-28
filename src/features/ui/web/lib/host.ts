// The item states main's integration host reports through HostView.renderItemStatus
// (src/integration/contracts.ts ItemStatus, plus 'running' at dispatch). Mirrored structurally.
import type { UIOrchestrationView } from '../../contracts'

export type HostItemStatus =
  | 'running'
  | 'done'
  | 'failed'
  | 'cancelled'
  | 'waiting'
  | 'pending'
  | 'blocked'
  | 'withheld'
  | 'guidance-only'
  | 'locked'

/** What each state reads as on a work item, following main's README section 7. */
export const HOST_STATUS_LABEL: Record<HostItemStatus, string> = {
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
  waiting: 'Waiting',
  pending: 'Queued',
  blocked: 'Blocked',
  withheld: 'In review',
  'guidance-only': 'Hint only',
  locked: 'Locked',
}

/** One-line explanation shown under an item in this state. */
export const HOST_STATUS_NOTE: Partial<Record<HostItemStatus, string>> = {
  failed: 'This step didn’t finish. Steps that depend on it are waiting.',
  cancelled: 'Stopped before it finished.',
  waiting: 'Waiting on an earlier step.',
  withheld: 'Held for review before it’s shown.',
}

/** The UI view plus the host's optional live-progress hooks (structurally HostView). */
export interface LiveView extends UIOrchestrationView {
  renderItemStatus?(requestId: string, itemId: string, status: HostItemStatus): void
  renderResults?(requestId: string, results: ReadonlyArray<{ itemId: string; status: HostItemStatus }>): void
}
