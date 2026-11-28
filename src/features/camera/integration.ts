/** Boundary for Bernard/Kenneth: attach to the camera window, then host.connect({ controls: [bridge.controls] }). */
export interface GestureEvent { eventId: string; gesture: 'thumbs_up' | 'open_palm' | 'pointing'; confidence: number; occurredAt: string }
export interface VisualResult {
  eventId: string
  sessionId: string
  executorId: string
  scope: 'single' | 'observation'
  occurredAt: string
  observations: string
  questionId: string | null
  stale: boolean
  presentation: { kind: 'unchanged' | 'update' | 'answer' | 'question' | 'artifact_request'; text: string; spokenSummary: string; uncertainty: string; memory: string; artifactBrief: string }
  artifactRequest: { questionId: string; userRequest: string; brief: string; requiresHostReview: boolean } | null
  evidence: Array<{ timestamp: string }>
  uncertainty: string
  metrics: { calls: number; sessionUsd: number; totalUsd: number; costUsd: number | null; costProvenance: 'actual' | 'list_price_estimate' | 'unknown' | 'local'; pricingVersion?: string; latencyMs: number; framesSent: number; evidenceWindowMs: number; bytesSent: number; inputTokens: number | null; outputTokens: number | null }
}
export function connectCameraEvents(target: EventTarget, options: { onVisual?: (result: VisualResult) => void; onGesture?: (gesture: GestureEvent) => void; onArtifactRequest?: (request: NonNullable<VisualResult['artifactRequest']>) => void; onState?: (state: { camera: 'off' | 'preview'; observation: 'off' | 'observing' | 'paused'; busy: boolean }) => void } = {}) {
  type Control = { eventId: string; kind: 'cancel'; source: 'gesture' }
  const listeners = new Set<(event: Control) => void>()
  const visual = (e: Event) => options.onVisual?.((e as CustomEvent<VisualResult>).detail)
  const gesture = (e: Event) => options.onGesture?.((e as CustomEvent<GestureEvent>).detail)
  const artifact = (e: Event) => options.onArtifactRequest?.((e as CustomEvent<NonNullable<VisualResult['artifactRequest']>>).detail)
  const state = (e: Event) => options.onState?.((e as CustomEvent<{ camera: 'off' | 'preview'; observation: 'off' | 'observing' | 'paused'; busy: boolean }>).detail)
  const control = (e: Event) => { const d = (e as CustomEvent<Control>).detail; if (d.kind === 'cancel' && d.source === 'gesture') listeners.forEach(fn => fn(d)) }
  target.addEventListener('quorum:visual', visual); target.addEventListener('quorum:gesture', gesture); target.addEventListener('quorum:control', control)
  target.addEventListener('quorum:artifact-request', artifact); target.addEventListener('quorum:camera-state', state)
  return {
    controls: { onControl(fn: (event: Control) => void) { listeners.add(fn); return () => { listeners.delete(fn) } } },
    dispose() { listeners.clear(); target.removeEventListener('quorum:visual', visual); target.removeEventListener('quorum:gesture', gesture); target.removeEventListener('quorum:control', control); target.removeEventListener('quorum:artifact-request', artifact); target.removeEventListener('quorum:camera-state', state) },
  }
}
