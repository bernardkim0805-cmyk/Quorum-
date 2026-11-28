# Camera mode handoff — Kenneth / Bernard

## Current owner decision

Camera mode is a separate view in Quorum's current frontend. Camera on means local observation; **answers happen only after user input**, not on timers. Root README's two-frame/timeline policy still needs team reconciliation before merge. Work is on Camera.hybrid; main and the published Mac installer are unchanged.

## Layout and controls

Large camera stage with overlay captions; one bottom call bar; Conversation/Workspace side-panel tabs. Match Quorum's existing colors, type and rounded surfaces.

| Control | Meaning |
|---|---|
| Open camera | After temporary-memory consent, starts browser preview, local gesture detection and local rolling samples. No paid call. |
| Type + Send | One explicit visual analysis using up to 12 current/retained frames and the question. Same rate and budget controls. |
| Microphone | First-use browser speech disclosure/permission. One utterance becomes an explicit question. No continuous listening, no transcription API key. Browser speech may process audio online. |
| Pause / Resume | One toggle. Pause suspends local analysis sampling and aborts inference; preview/gestures stay local and live. Retained samples expire within their original 30-second window. Resume preserves original deadline, quota and budget. |
| CC | Toggle overlay captions; keep conversation history. |
| Audio | Toggle short local-device-voice read-aloud. Never silently use cloud TTS. |
| Clear output | Clear conversation/captions; preserve bounded working memory and all spending counters. Suppress pre-clear in-flight visible output. |
| End session / Close | Release webcam, abort microphone and inference, discard images and working context. Already-sent data cannot be recalled. |
| Workspace → Prepare plan | Explicitly submit the reviewed brief through the existing backend. Close camera mode, show Quorum's normal plan approval, then execute only after approval. |

An inactive/paused camera does not trigger API work. No background timers send frames. Hiding/closing the tab, withdrawing consent, capture/provider failure, expiry or a limit clears observation. Open palm cancels; thumbs-up is metadata only and never spending/quiz approval. Ask while paused can use remaining frozen evidence until it expires. Typed input remains available if speech recognition is unsupported. First-use disclosure carries microphone details; do not clutter the conversation with setup paragraphs. Show a minimal allowance bar, with optional diagnostics separately.

## Output and policy

Only concise useful timestamped answers, relevant uncertainty and requested artifact briefs. No raw frames, internal memory or repeated narration in captions/chat. Ordinary explanations and lessons are allowed; ask for missing inputs only when necessary. Apply host/course rules to assessed submissions. Never infer identity/emotion/attention, grade, answer protected quizzes or unlock assessed work. Learning camera context remains blocked.

A brief is not a completed essay/lesson. Add complete readable notes/source text for larger deliverables. Sampled camera memory cannot guarantee every page was captured. No camera update auto-launches agents. The existing workspace planner, approval, engine, review and Markdown result flow remain their owners' implementations.

## Source and integration

- `dev/camera`: capture-session UI. `browser.ts`: acquisition only, CameraInputConnection unchanged.
- `observation.mjs`: local-only bounded capture scheduler, no executor callback.
- `VideoMode.tsx`: Quorum presentation, conversation and workspace handoff.
- `/api/camera/[...path]`: same-origin allowlisted loopback bridge. Parent/iframe messages validate both origin and source window, and carry captions/briefs/state only.
- `connectCameraEvents`: onVisual, onGesture, onState, onArtifactRequest plus unchanged cancel ControlSource. VisualResult adds questionId, stale, presentation, artifactRequest and timestamp-only evidence.
- CSRF-protected camera endpoints: session/analyze/pause/resume/stop/question/result. A question returns questionId; results can be polled by that ID. Keep at most ten correlated answers within the five-minute session. Source labels (`ui`/`voiceos`) are metadata, not authorization.
- The host can inject a registered VisionExecutor. The demo uses a private explicitly configured OpenAI connection, without automatic fallback. Bernard owns automatic VoiceOS question/reply bridging; captions and built-in browser input work without it.

## Test preview and security

Use `npm run camera:preview` after installing root/engine/web dependencies, building the engine, fetching camera assets and privately setting the server key in ignored `.env.local`. Open http://127.0.0.1:4320. No frontend key entry is needed. This explicitly enabled development harness binds loopback and keeps production desktop-cookie auth unchanged. The already-published Electron beta blocks camera; use this browser preview until the owners rebuild/update that installer.

At most 30 seconds / 60 frames / 6 MB in memory; at most 12 images, 512-pixel sides per requested analysis. No recording or disk images. Five-minute sessions and five-second minimum paid-call cadence. Combined preview allowance: $0.75 camera + $0.25 workspace, with persistent conservative reservation ledgers. Standalone camera allowance remains $1. Never delete ledgers, run duplicate servers or alternate worktrees to evade limits. Provider retention rules apply; store:false is not a zero-retention guarantee.

Acceptance: Open and wait without inputs (zero API requests); type a question; speak one with permission; verify captions/Audio controls; Pause/Resume one toggle; ask about paused evidence; clear output without resetting usage; request a lesson and review its workspace brief/plan; approve for a real result; End and confirm the OS camera indicator goes off. Verify physical gestures and microphone recognition on the Mac. Automated microphone tests simulate recognition and do not prove the actual speech service works.
