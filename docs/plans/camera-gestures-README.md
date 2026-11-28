# Camera gestures: requirements for the camera feature

**For:** the owner of the camera input feature (`src/features/camera/`, `Camera-branch`).
**From:** the VoiceOS and capture side (branch `bernard/claude`).
**Status:** proposal to agree. Nothing here is built, and nothing changes your existing `CameraInputConnection` contract until we agree.
**Related:** [camera live activity README](camera-live-activity-README.md) (understanding what the user is doing, live).

## Why we need this

Quorum takes voice commands through VoiceOS and passes them to AI agents. Hand gestures from the camera add two things voice can't do well:

1. **Controls:** quick yes, no, or stop without touching the computer.
2. **Explanations:** showing what you mean while you talk ("make it *this* big", "it loops *like this*").

**You own:** camera access, hand detection, gesture recognition, and describing hand movement.
**We own:** what a gesture *does* in Quorum, combining it with speech, and passing it to the AI agents.

## Two kinds of gestures

| | Control gestures | Explanatory gestures |
|---|---|---|
| Purpose | Answer something Quorum is waiting on | Add meaning to what the user is saying |
| Examples | 👍 approve, ✋ cancel/stop | Hands apart ("this big"), tracing a circle ("loops like this"), pointing from one place to another ("from here to there") |
| What you send | A gesture name and confidence | A short description of the movement, with timing |
| Difficulty | Low: fixed poses | High: free-form motion, needs testing |

## 1. Control gestures

### Gestures

| Name | Gesture | Quorum action (our side) |
|---|---|---|
| `thumbs_up` | 👍 | Approve the pending confirmation |
| `open_palm` | ✋ | Cancel the pending confirmation, or stop the active task |
| `pointing` | 👉 | Reserved for later |

### What we need from you

- Emit one `GestureEvent` per gesture: a held gesture is **one event**, not one per frame.
- Include a confidence from 0 to 1. We ignore events below an agreed threshold (proposed 0.8).
- Report quickly: aim for under 300 ms from the gesture to the event.
- Each event gets a unique `eventId`, so repeats can be ignored.

### What we handle (not your job)

- Gestures only count while Quorum is waiting on something, and they expire after a short window. A gesture never starts a task.
- Anything that costs money (for example switching to a paid API) still needs on-screen or spoken confirmation. A gesture alone is never enough.

## 2. Explanatory gestures

### When to capture

Capture a **gesture segment** (the hand movement over a few seconds) only when:

- the user is speaking to Quorum, **and**
- hands are visible and moving with intent (not resting or typing).

We can't tell you exactly when a word like "this" was spoken: VoiceOS gives us the full transcript but no per-word timing. So while the user speaks, keep a short **in-memory** buffer of hand-motion descriptions (no frames or images), and send segments with accurate timestamps. We match them to the transcript by time. Discard buffered motion after about 10 seconds and when the camera turns off. Anything longer, or stored, needs the capture and retention policy that `main`'s README calls for first.

### What to send

A `GestureSegment` with:

- **Timing:** start and end time (wall clock) and duration (from a monotonic clock).
- **Hands:** left, right, or both.
- **A short plain-text description** of the motion, at most about 200 characters, for example:
  - "Both hands moved apart to about 40 cm and held"
  - "Right index finger traced a clockwise circle, about 20 cm wide"
  - "Right hand pointed left, then swept to the right"
- **Optional structured features:** movement path type (`apart`, `together`, `circle`, `line`, `point`, `other`), approximate size, and direction.
- **Confidence** from 0 to 1.
- **Whether still frames are available** for this segment (true/false). Send no images by default.

### Why text, not video

Each description is sent to AI agents with the user's command. A short text description costs a few dozen tokens; images or video cost far more and send the user's camera feed to an AI service. So:

- **Default:** descriptions only.
- **Only if needed:** we may ask you for 1–2 still frames for a specific segment, and only after an explicit user action for that request (for example "look at what I'm showing you"); a standing setting isn't enough. Frames are then sent to a vision AI (a free local model by default, or Claude or ChatGPT if the user has one).

### Accuracy

Explanatory gestures are ambiguous. Report honest confidence. When it's low, we ask the user ("Did you mean a circular loop?") rather than guessing, so a low-confidence segment is more useful than a wrong high-confidence one.

## Privacy requirements (both kinds)

- The camera runs **only when the user turns it on**, with a clear indicator while it's active.
- All detection runs **on the user's computer**. No video is uploaded for detection.
- **No frames or video are saved** by default.
- Only gesture names, descriptions, confidence, and timing reach our side. Still frames are sent only on request, after an explicit user action.
- Confidence and uncertainty are shown to the user, not just used internally.
- Hand landmark coordinates stay inside the camera feature unless we later agree otherwise.

## Suggested tooling (free, local)

- **MediaPipe Hand Landmarker:** finds 21 points per hand in each frame. Use it for explanatory motion.
- **MediaPipe Gesture Recognizer:** recognizes common poses (thumbs up, open palm, pointing). Use it for control gestures.

Both run on-device, including in the browser, with no API key or per-use cost. This is a suggestion; use whatever works best for you.

## Proposed interface

Defined in [`src/proposals/capture.ts`](../../src/proposals/capture.ts) on `bernard/claude`:

```ts
type GestureLabel = 'thumbs_up' | 'open_palm' | 'pointing'

interface GestureEvent {          // control gestures
  eventId: string
  gesture: GestureLabel
  confidence: number              // 0–1
  occurredAt: string              // ISO timestamp
}

interface GestureSegment {        // explanatory gestures
  segmentId: string
  startedAt: string               // ISO timestamp
  endedAt: string
  durationMs: number              // monotonic
  hands: 'left' | 'right' | 'both'
  description: string             // ≤ ~200 chars, plain text
  motion?: { path: 'apart' | 'together' | 'circle' | 'line' | 'point' | 'other'; approxSizeCm?: number; direction?: string }
  confidence: number              // 0–1
  framesAvailable: boolean
}

interface GestureInput {
  onGesture(listener: (event: GestureEvent) => void): () => void
  onSegment(listener: (segment: GestureSegment) => void): () => void
  /** Only called after an explicit user action; returns at most 2 still frames. */
  requestFrames(segmentId: string, signal: AbortSignal): Promise<Array<{ mimeType: string; data: Uint8Array }>>
}
```

The existing `CameraInputConnection` / `CameraFrame` contract stays as it is. These could be added beside it or implemented by it; your call.

## Acceptance checks

- Holding 👍 for 2 seconds produces exactly one `thumbs_up` event.
- No events or segments are produced while the camera is off.
- Resting or typing hands produce no segments, or only low-confidence ones.
- A "this big" gesture produces a segment whose description mentions hands apart with an approximate size, and timestamps inside the spoken phrase's time window.
- No frames are produced unless `requestFrames` is called.
- Nothing is written to disk by default.

## Questions for you

1. Which gestures can you recognize reliably today, and at what confidence?
2. Can you produce motion descriptions, or should you send structured features and we write the text?
3. What latency can you hit on a typical laptop?
4. Browser or native app: where does the camera feature run?
5. Do you want to extend `CameraInputConnection` or add a separate `GestureInput`?

Related plan: [VoiceOS capture](voiceos-capture.md#camera-gesture-input-consumed-not-built-here).
