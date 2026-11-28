/**
 * PROPOSAL — not coordinated. Do not import from feature code until agreed.
 * See docs/plans/voiceos-capture.md and docs/plans/voiceos-findings.md.
 */

/** Where an item came from. Only `voiceos-*` sources exist today. */
export type CaptureSource = 'voiceos-tool-args' | 'voiceos-attachment' | 'editor-adapter'

export interface CaptureScope {
  allowSelectedText: boolean
  allowFiles: boolean
  /** Resolved private roots; never logged or forwarded. */
  allowedRoots: string[]
  maxFileBytes: number
  maxSelectionChars: number
}

/**
 * Raw inputs from a confirmed `quorum_submit_task` call, before validation.
 * Field set follows main's README (section 1, proposed request fields).
 */
export interface VoiceOSSubmitArgs {
  instruction: string
  /** VoiceOS's own interpretation of the screen and problem; agent-supplied, not verified capture. */
  problem_description?: string
  /** Recorded with provenance `agent-supplied`. */
  selected_text?: string
  /** Host-substituted absolute paths; unresolved `attached_file_N` strings are rejected. */
  attachments?: string[]
  /** 0–100; converted to validated preference weights. Wins over `preference`. */
  quality_percent?: number
  preference?: 'cheap' | 'balanced' | 'best'
  /** Free-text destination; resolved to the workspace or an authorized external target. */
  destination?: string
  /** Requested export format, for example "pdf". */
  output_format?: string
}

/** Validated request fields handed to the host (README: `preferences`, `destination`, `outputFormat`). */
export interface ValidatedSubmission {
  instruction: string
  problemDescription?: { text: string; provenance: 'agent-supplied' }
  selection?: { text: string; provenance: 'agent-supplied' | 'adapter-read' }
  attachments: Array<{ refId: string; mimeType: string; byteCount: number }>
  preferences?: { qualityWeight: number; efficiencyWeight: number; source: 'quality_percent' | 'preset' }
  destination: { type: 'workspace' } | { type: 'external'; provider: string; ref: string }
  outputFormat?: 'pdf' | 'docx' | 'md' | 'txt' | 'folder'
}

export interface CaptureRequest {
  captureId: string
  requestId: string
  trigger: 'voiceos-tool-call' | 'user-action'
  scope: CaptureScope
}

/** From VoiceOS hook payloads only; ordinary tool calls do not carry it. */
export interface FrontmostApp {
  bundleId?: string
  name?: string
}

export interface SelectionItem {
  kind: 'selection'
  source: CaptureSource
  /** Content: stays local, excluded from logs and telemetry. */
  text: string
  charCount: number
  /** `agent-supplied`: the VoiceOS model copied it into an argument; fidelity unverified. */
  provenance: 'agent-supplied' | 'adapter-read'
}

export interface FileReferenceItem {
  kind: 'file'
  /** Opaque ID; the private path is resolved by the capture service and never crosses this boundary. */
  refId: string
  source: CaptureSource
  mimeType: string
  byteCount: number
  sha256: string
}

export type CaptureItem = SelectionItem | FileReferenceItem

export type CaptureErrorCode =
  | 'capture_disabled'
  | 'permission_denied'
  | 'not_available'
  | 'unresolved_reference'
  | 'outside_allowed_roots'
  | 'excluded_path'
  | 'too_large'
  | 'unsupported_type'
  | 'cancelled'
  | 'timeout'
  | 'internal'

export interface CaptureError {
  code: CaptureErrorCode
  /** Fixed template; never contains content, paths, or file names. */
  message: string
  /** Index of the offending input, when applicable. */
  inputIndex?: number
}

export interface CaptureResult {
  captureId: string
  status: 'complete' | 'partial' | 'failed' | 'cancelled'
  items: CaptureItem[]
  rejected: CaptureError[]
  capturedAt: string
}

export interface CaptureService {
  capture(request: CaptureRequest, args: VoiceOSSubmitArgs, signal: AbortSignal): Promise<CaptureResult>
  /** Deletes Quorum-held copies; idempotent. */
  release(captureId: string): Promise<void>
}

/**
 * Gesture events produced by the camera feature (owned separately) and consumed
 * as controls. Carries no frames, images, or landmarks.
 */
export type GestureLabel = 'thumbs_up' | 'open_palm' | 'pointing'

export interface GestureEvent {
  eventId: string
  gesture: GestureLabel
  /** 0–1; events below the agreed threshold are ignored. */
  confidence: number
  occurredAt: string
}

/** A few seconds of explanatory hand motion, described in text; no frames by default. */
export interface GestureSegment {
  segmentId: string
  startedAt: string
  endedAt: string
  /** Monotonic duration. */
  durationMs: number
  hands: 'left' | 'right' | 'both'
  /** Plain text, about 200 characters at most. */
  description: string
  motion?: {
    path: 'apart' | 'together' | 'circle' | 'line' | 'point' | 'other'
    approxSizeCm?: number
    direction?: string
  }
  confidence: number
  framesAvailable: boolean
}

export interface GestureInput {
  /** Returns an unsubscribe function. */
  onGesture(listener: (event: GestureEvent) => void): () => void
  onSegment(listener: (segment: GestureSegment) => void): () => void
  /** Only called after an explicit user action; returns at most 2 still frames. */
  requestFrames(segmentId: string, signal: AbortSignal): Promise<Array<{ mimeType: string; data: Uint8Array }>>
}

/**
 * Live activity from on-device camera detection (owned separately). Emitted on
 * state changes only; used to offer help, never for grading or unlocking.
 */
export type ActivityState =
  | 'present'
  | 'away'
  | 'typing'
  | 'writing'
  | 'holding_object'
  | 'showing_to_camera'
  | 'pointing_at_screen'
  | 'other'

export interface ActivityEvent {
  eventId: string
  state: ActivityState
  confidence: number
  objectLabel?: string
  startedAt: string
}

export interface ActivityInput {
  onActivity(listener: (event: ActivityEvent) => void): () => void
  currentActivity(): ActivityEvent | null
}

/**
 * Interim side channel (decision D2) until `UserRequest` gains an agreed
 * attachment field. Keyed by the existing `UserRequest.id`.
 */
export interface RequestContextProvider {
  getContext(requestId: string): Promise<{ captureId: string; items: CaptureItem[] } | undefined>
}
