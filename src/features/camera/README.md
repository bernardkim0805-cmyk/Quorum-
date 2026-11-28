# Camera.hybrid: temporal process observation

Camera.hybrid combines local continuous hand-gesture detection with OpenAI image-sequence reasoning while the user works. No Ollama installation is needed for this test interface. Single-image analysis and upload remain available.

## Scope decision

Mars explicitly requested this revision on 2026-11-28 after reviewing the earlier two-frame, on-demand-only implementation. This changes the camera scope: observation can retain a short rolling frame window in memory and request repeated multi-frame analysis after an explicit start. It supersedes the earlier two-frame restriction for this branch. Root README.md remains untouched and still describes the team's more restrictive camera policy; reconcile that policy with this owner-authorized feature before merging it as the team-wide default. This document does not claim the full team approved a new policy.

CameraInputConnection is unchanged. browser.ts remains acquisition-only. The test UI lives in dev/camera. Bernard owns VoiceOS, registration and task routing; Kenneth owns main UI presentation; Justin owns Learning policy. This feature emits observations and controls, without creating an independent assistant or executing external actions.

## Setup on Mac or Windows

Use Node 24 LTS and Chrome or Edge. From a checkout of Camera.hybrid:

```sh
npm ci
npm run camera:assets
npm run camera
```

Open http://127.0.0.1:4317 on that same computer. Configure QUORUM_OPENAI_API_KEY privately in ignored .env.local. Never commit or paste the key into chat, logs or browser code. The backend alone reads it and calls OpenAI. No local vision-model server is required. MediaPipe 1.2.3 and gesture model v1 download during asset setup, then run locally.

## Observe a process

1. Open camera and grant permission. This starts preview and local gestures, without sending images to OpenAI.
2. Explain the project, requirements and what help you want in the goal field. Describe details the camera cannot see.
3. Check OpenAI transmission consent and the separate observation/temporary-buffer consent.
4. Click Start observing my process. The window samples at a target of two frames per second; hardware load may lower the rate. At most once every five seconds, it selects up to twelve chronological frames and sends them with the goal and bounded previous observations. API latency adds to the update interval. There is no queue of analyses.
5. Read Current action, Sequence and changes, Help now, and Uncertainty. Previous model-generated observations provide process memory across windows; the model is instructed to correct them when new evidence disagrees. Treat suggestions and possible mistakes as interpretations requiring user review.
6. Stop observing / cancel clears the rolling window and aborts the current executor. The camera may remain active locally. Stop camera & clear also releases tracks, clears uploads, textual context and visible results. Hiding the tab, revoking either consent, changing the goal, an error, or reaching the five-minute limit also stops observation. Open palm cancels; thumbs-up grants no approval.

One-shot Analyze now uses one current frame or one uploaded image, and is disabled while observation is running. Uploading an image stops observation, but upload alone makes no AI request.

## Temporal evidence and retention

The in-memory window is limited to 30 seconds, 60 frames and 6,000,000 base64 characters, with the oldest samples evicted first. At most twelve samples spanning no more than 30 seconds enter each API call. The server verifies dimensions (512 pixels per side), ordering, count and evidence-window span. Request sizes, text context and output are bounded. The text summary is capped at 2,000 characters and cleared when the session ends. Up to ten text result entries remain visible until camera clear/page close; raw frames never enter history or telemetry.

This is sampled video understanding through ordered images, not native video-file ingestion, recording or analysis of every webcam frame. Fast, hidden and out-of-frame actions can be missed. It does not measure physical dimensions or guarantee recognition of arbitrary activity. The first update typically needs the initial five-second capture window plus inference time. Long-term process memory is a fallible text summary, not a retained full-session video.

Frames/video are never written to disk. The rolling window clears immediately on stop; already-sent requests cannot be recalled. OpenAI uses store:false, which does not guarantee zero provider retention. Camera images leave the computer only for a one-shot action or the explicitly authorized observation session. There is no inference merely from opening the camera or enabling local gestures.

## Usage, costs and security

Five-minute sessions; 60-call maximum; at least five seconds between starts; one inference in flight. Paid limits stay $0.50 per session and $1 cumulative camera allowance. Each call reserves $0.05 in ignored .local/camera-budget.json before dispatch. Provider-reported tokens replace that reservation with the list-price estimate; unknown/aborted outcomes keep the reservation. Never delete this ledger to continue testing, or run multiple servers against it. These are camera-side controls, not account-wide billing caps. Observation stops on a limit or provider error instead of retrying or changing providers.

OpenAI pricingVersion is openai-terra-list-2026-11, adjacent to the $1/M input and $5/M output rates in executors.mjs. Metrics report cost provenance, price version, token counts, calls, evidence span, frame count, bytes, latency, session cost and cumulative cost. List-price estimates are not actual invoices after credits. Unknown counts remain null.

The test server exposes only the explicitly configured OpenAI connection, named demo-openai; it does not claim this development connection is registered automatically. The injected VisionExecutor interface remains available for the real host to supply its connected, authorized agent. The older local executor remains a separately injectable adapter, but is not a setup requirement, UI choice or automatic fallback.

Learning mode remains blocked before executor dispatch. No identity, emotion, attention, sensitive-trait, grading or quiz inference is permitted. Gestures cannot authorize paid actions or unlock assessed work. Hand landmarks stay in the camera pipeline. Host/Origin checks, CSRF token, CSP, loopback binding, asset allowlist, fixed errors, bounded bodies and key redaction remain. This server is for one trusted local user, not public deployment.

## Host integration and tests

connectCameraEvents forwards gesture metadata, cancel controls and VisualResult events. VisualResult now includes scope (single or observation), timestamped evidence, executorId and evidenceWindowMs. The host decides how results reach its UI and VoiceOS. The camera does not independently make VoiceOS speak.

Run npm run check, npm test and npm run test:camera. Unit tests cover the multi-frame cap, ordered evidence, consent scope, bounded window, call cadence, no overlap, memory clearing, no retry, timeout/end-of-session, stale-result suppression, cost reservations, Learning and gestures. Browser smoke tests use a synthetic webcam; physical gestures and complex-project reasoning need user acceptance testing on the actual laptop.
