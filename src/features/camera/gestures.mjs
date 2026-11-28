/** Require a stable pose and release; timestamps come from monotonic camera processing time. */
export function createGestureGate(emit, holdMs = 120) {
  let candidate = '', since = 0, held = '', releasedAt = null
  return (label, confidence, time) => {
    if (!label || confidence < 0.8) {
      candidate = ''
      releasedAt ??= time
      if (time - releasedAt >= 250) held = ''
      return
    }
    releasedAt = null
    if (candidate !== label) { candidate = label; since = time }
    if (time - since >= holdMs && held !== label) {
      held = label
      emit({ eventId: crypto.randomUUID(), gesture: label, confidence, occurredAt: new Date().toISOString() })
    }
  }
}
