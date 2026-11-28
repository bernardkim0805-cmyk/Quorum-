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
5. Read concise timestamped captions and answers. Unchanged scenes stay quiet; working memory and metrics stay out of the main feed. Ask questions during observation or pause. Clear output clears only visible text. Previous model-generated memory is fallible and can be corrected; treat suggested mistakes as interpretations requiring review.
6. Pause observation suspends analysis capture and automatic sends; existing evidence expires within its original 30-second window. Resume preserves the original session deadline and quotas. Stop session / cancel clears the rolling window and aborts the current executor. The camera may remain active locally. Stop camera & clear also releases tracks, clears uploads, textual context and visible results. Hiding the tab, revoking either consent, changing the goal, an error, or reaching the five-minute limit also stops observation. Open palm cancels; thumbs-up grants no approval.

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

connectCameraEvents forwards gesture metadata, cancel controls, state, artifact requests and VisualResult events. VisualResult now includes scope (single or observation), timestamped evidence, executorId and evidenceWindowMs. The host decides how results reach its UI and VoiceOS. The camera does not independently make VoiceOS speak.

Run npm run check, npm test and npm run test:camera. Unit tests cover the multi-frame cap, ordered evidence, consent scope, bounded window, call cadence, no overlap, memory clearing, no retry, timeout/end-of-session, stale-result suppression, cost reservations, Learning and gestures. Browser smoke tests use a synthetic webcam; physical gestures and complex-project reasoning need user acceptance testing on the actual laptop.

## Integrated Camera mode (Quorum frontend)

Camera mode is available from the Quorum app button. It is a separate session view: live video and camera controls, concise captions, and a workspace request side panel. It reuses the same camera service through a same-origin, allowlisted loopback bridge, rather than duplicating perception or exposing a provider key. Parent/iframe messages check both source window and origin. Only captions and explicit artifact briefs cross that presentation boundary; raw frames and internal model memory do not.

For a full browser preview with the real desktop backend (not sample orchestration), install dependencies once:

```sh
npm ci
npm --prefix engine ci
npm --prefix engine run build
npm --prefix src/features/ui/web ci
npm run camera:assets
npm run camera:preview
```

Stop other camera servers before this command. Open http://127.0.0.1:4320 and choose **Camera mode**. This local development harness uses the existing server-side key in ignored `.env.local` to create a private registered preview connection under `.local/camera-preview/`. No key entry in the frontend is necessary. The camera child service uses port 4319. Nothing captures or invokes AI until the user acts and consents.

The development harness explicitly enables loopback-only development access to the existing desktop backend. Production/packaged cookie authentication is unchanged. It must never bind to a public interface or be deployed. The published Mac beta does not include this branch; its Electron permissions currently disable camera, so test this browser preview rather than assuming the published installer supports Camera mode.

During the combined preview the cumulative allowance is divided into **$0.75 camera + $0.25 workspace**. Camera also retains its $0.50/session, five-minute and 60-call limits. Workspace calls allow only the configured Terra model, bound text input and output, reserve $0.10 per paid attempt and settle reported tokens using the versioned $1/$5 per-million estimate. Failures retain reservations; no ledger reset on UI clear. The two private ledgers persist across restarts. Standalone `npm run camera` retains its original $1 camera-only allowance. Never run multiple servers/processes against those ledgers or alternate harnesses to evade the allowance.

Ask an explicit long-document question to produce a draft brief in the side panel. Review it, add complete sources and click **Prepare workspace plan**. Planning may use API tokens. The camera view closes, releasing capture; the ordinary Quorum approval UI shows the plan. Approve to execute, then view/save the real Markdown result. No camera update auto-launches a workspace task. Existing course rules and user review still apply. See [UI_HANDOFF.md](UI_HANDOFF.md) for the exact controls, contracts and testing sequence.

