# Camera live activity: requirements for the camera feature

**For:** the owner of the camera input feature (`src/features/camera/`, `Camera-branch`).
**From:** the VoiceOS and capture side (branch `bernard/claude`).
**Status:** proposal to agree. Nothing here is built, and nothing changes your existing `CameraInputConnection` contract until we agree.
**Related:** [camera gestures README](camera-gestures-README.md), which covers control and explanatory gestures. This file covers understanding what the user is doing, live.

## Goal

While the camera is on, Quorum should know roughly what the user is doing ("typing", "writing on paper", "holding up a notebook", "away") so it can offer help at the right moment, for example "You're holding a diagram. Want me to read it?". It must stay free for users without paid AI plans and must not send a continuous video feed to any AI service.

**You own:** camera access, on-device detection, turning detections into activity states, and supplying still frames when asked.
**We own:** what Quorum does with activity states, when to ask a vision AI, and which AI to use (via agent registration).

## Two layers

### Layer 1: always on, local, free

Runs on every frame (or every few frames) on the user's computer. No AI service, no network, no cost beyond local CPU/GPU and battery.

| Signal | Suggested tool (free, on-device) |
|---|---|
| Hands and gestures | MediaPipe Hand Landmarker / Gesture Recognizer (see the gestures README) |
| Body pose (sitting, standing, leaning in, turned away) | MediaPipe Pose Landmarker |
| Presence (someone is at the computer or not) | MediaPipe Face Detector. Detection only, **never** recognition of who someone is. |
| Objects (phone, notebook, pen, paper) | MediaPipe Object Detector |

Combine these into a small set of **activity states**:

| State | Example trigger |
|---|---|
| `present` / `away` | Person detected / not detected for a few seconds |
| `typing` | Hands low and moving over the keyboard area |
| `writing` | Hand holding a pen over paper |
| `holding_object` | Hand holding a detected object, with its label (for example `notebook`) |
| `showing_to_camera` | Object raised toward the camera and held still |
| `pointing_at_screen` | Pointing pose directed at the screen |
| `other` | None of the above with enough confidence |

These are suggestions; tell us which you can detect reliably.

### Layer 2: on demand, a smarter AI

Frames leave the computer **only after an explicit user action**, as `main`'s README requires. We then ask you for 1–2 still frames and send them to a vision AI.

- **Sends frames:** the user says "look at this", "what's this?", or similar, or presses a "Look" control, while the camera is on.
- **Only offers:** when `showing_to_camera` starts, or a task could use visual context, Quorum *offers* ("Want me to look at that?"). Nothing is sent unless the user says yes.

Which AI is used depends on the user's registered agents, like every other agent in Quorum:

| Option | Cost |
|---|---|
| Local vision model through Ollama | Free (a few GB download; less accurate) |
| Claude or ChatGPT | Paid with an API key, or within a subscription where supported. Cheap at a frame or two per question. |

Quorum never switches to a paid option without the user's explicit consent.

**Why two layers:** this is live local detection plus on-demand image analysis, **not continuous video reasoning**. A big vision AI watching continuously would mean thousands of images per hour, which is slow, expensive, and a privacy risk. Layer 1 keeps the cost near zero; layer 2 is used a few times per session, each time because the user asked.

## What we need from you

- Emit an `ActivityEvent` when the activity state **changes**, not every frame. Debounce so brief flickers don't produce events.
- Include confidence from 0 to 1. We ignore low-confidence states.
- For `holding_object` and `showing_to_camera`, include the detected object label when you have one.
- Supply still frames only through `requestFrames`, and only when it is called.
- Keep detection running at a frame rate that stays comfortable on a typical laptop. Tell us what you can sustain.

## Privacy requirements

- The camera runs **only when the user turns it on**, with a clear "camera active" indicator. Turning it off stops detection immediately.
- All layer-1 detection runs **on the user's computer**. No video is uploaded for detection.
- **No frames or video are saved** by default. Activity states are kept in memory only.
- Frames leave the computer only through `requestFrames`, after an explicit user action, for a specific question, sent to an authorized vision-capable agent the user connected.
- Confidence and uncertainty are always visible to the user, including on activity states.
- Timeline buffers or contact sheets (several frames over time) are out of scope until a capture and retention policy is agreed.
- No face recognition, identity, emotion, or sensitive-trait inference.
- If other people are visible, treat them the same way: no identification, and no frames sent without the user's explicit action.

### Learning mode rule (from `justin/student-guardrails`)

Camera signals must **never** be used to grade students, judge attention or focus, unlock assessed work, or answer quizzes. Activity states may only be used to *offer help* ("want me to read that?"). In Learning mode, the host must ignore activity states for every decision except offering help.

## Proposed interface

Defined in [`src/proposals/capture.ts`](../../src/proposals/capture.ts) on `bernard/claude`, next to the gesture types:

```ts
type ActivityState =
  | 'present' | 'away' | 'typing' | 'writing' | 'holding_object'
  | 'showing_to_camera' | 'pointing_at_screen' | 'other'

interface ActivityEvent {
  eventId: string
  state: ActivityState
  confidence: number          // 0–1
  objectLabel?: string        // for holding_object / showing_to_camera
  startedAt: string           // ISO timestamp when this state began
}

interface ActivityInput {
  onActivity(listener: (event: ActivityEvent) => void): () => void
  currentActivity(): ActivityEvent | null
}
```

Still frames for layer 2 reuse `GestureInput.requestFrames` from the gestures README, or a shared `requestFrames` if you prefer one entry point.

## Acceptance checks

- With the camera off, no events are produced and `currentActivity()` returns null.
- Sitting still and typing produces one `typing` event, not a stream of them.
- Leaving the desk for a few seconds produces `away`; returning produces `present`.
- Holding a notebook up to the camera produces `showing_to_camera` with `objectLabel: 'notebook'` when detectable.
- No frame is produced unless `requestFrames` is called, and Quorum only calls it after an explicit user action.
- `showing_to_camera` produces an offer, never a frame.
- Nothing is written to disk by default.
- CPU use stays reasonable for continuous use (state the number you measured).

## Questions for you

1. Which activity states can you detect reliably, and at what confidence?
2. What frame rate and CPU usage can layer 1 sustain on a typical laptop?
3. Should activity and gestures share one pipeline and one `requestFrames`?
4. Browser or native app: where does the camera feature run?
5. Any states you think are missing for how people actually work?
