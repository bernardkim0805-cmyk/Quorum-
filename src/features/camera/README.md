# Camera and visual assistance — Mac demo

Both existing camera branches share the same acquisition, security, provider and integration code. `variant.mjs` selects `openai` (regular sampling) or `hybrid` (local gesture recognition and change filtering, with a 15-second semantic heartbeat). Complex reasoning uses OpenAI in both. Ollama is not required.

## Start on Bernard's Mac

Use Node.js 24 LTS and Chrome. Fetch the desired existing branch (`Camera.openai-branch` or `Camera.hybrid`), then:

```sh
npm ci
npm run camera:assets  # required for hybrid; downloads pinned MediaPipe 1.2.3 and model v1
npm run camera
```

Open http://127.0.0.1:4317 on the same Mac. The local backend reads `QUORUM_OPENAI_API_KEY` from the root ignored `.env.local`. The key is NOT in Git, archives, page source or responses. Bernard must configure a key privately on his Mac; the key created on Mars's machine is not automatically installed there. Do not paste credentials into chat, commit them or send them through browser inputs. Its chosen lifetime was 24 hours.

1. Open camera and grant permission; this alone sends no images.
2. Describe the project and what help you want. Authorize sending selected images to OpenAI for this session.
3. For live assistance, stop the server and launch `npm run camera:live` (the separately authorized demo extension), then press Start live assistance. Default `npm run camera` permits only explicit one-shot analysis and releases captured frames after each result. OpenAI mode analyzes at most once per five seconds. Hybrid skips small changes but checks at least every 15 seconds when available. API latency adds to this cadence; one call is in flight at a time per session.
4. Show a project, make a visible change and inspect observations/advice. Review recent process selects beginning/middle/end from the last 60 samples. Image upload supports one-shot analysis. Advice is model-generated and needs user review.
5. Hybrid: hold thumbs-up or open palm. Each held pose emits once. Open palm stops watching and emits a cancel control. Thumbs-up emits metadata only, never authorizes spending or answers a quiz.
6. Stop camera & clear releases tracks and clears frame/history buffers. Hiding the tab also stops acquisition. Stop watching ends cloud calls while retaining only the bounded current in-memory timeline until camera clear/page close or automatic five-minute session expiry. No video recording or disk saving of images.

## Alignment with latest main README

Reviewed `main` through `e0e3dbe` and the camera proposals on `bernard/claude` through `3323920`. Preserve the original `CameraInputConnection`; `browser.ts` implements it without UI rendering. The optional test UI is under `dev/camera`, outside the feature implementation. `integration.ts` supplies a ControlSource-compatible adapter and typed visual events for Bernard/Kenneth. Agent connections, MCP tools, agent routing and the main UI are still owned by their contributors. No autonomous task dispatch or claim of automatic VoiceOS speech is added here.

The main README's default remains local detection plus **on-demand 1–2 stills**. Live cloud assistance and an in-memory 60-sample timeline are **explicit opt-in extensions requested by Mars**, not an assertion that the team approved continuous cloud inference. Single capture analysis uses at most two recent images; explicit process review uses three. Bernard/Justin must agree on host policy before wiring the extensions into the main app. The harness is Workspace-only; the service rejects Learning mode before sending data. The host can force this block using `QUORUM_CAMERA_LEARNING=true`. Never forward camera observations through another field to bypass this restriction.

## Limits and privacy

Five-minute sessions, 60-call maximum, five-second minimum interval, $0.50/session and $1 cumulative camera allowance. The private `.local/camera-budget.json` ledger persists across restarts. Every attempt reserves $0.05 before dispatch; known provider usage replaces the reservation using Terra's $1/M input and $5/M output list prices. Unknown/aborted outcomes retain their full reservation. This is a conservative camera-side guard, not an account-wide billing limit; do not run multiple server processes against one ledger. No automatic retries or paid provider fallback. Do not delete the ledger during demo testing. Cancellation cannot undo already billed provider processing.

Images are JPEG, at most 512 pixels on either side, up to three per call, low detail. Context and output are bounded. Small handwriting can require a closer capture; this demo does not guarantee OCR of fine text. Frame changes are pixel changes, not an activity classifier. Activity labels such as typing/writing/presence and explanatory gestures are deferred. No identification, emotion or attention inference, grading or learning unlocking. Cloud retention differs from local retention; `store:false` is set, but does not guarantee zero provider retention.

The backend binds only to 127.0.0.1, checks Host/Origin and a per-process anti-CSRF token, serves an explicit asset allowlist, bounds request bodies, and emits fixed error codes. CSP blocks third-party network traffic in the test page. The OpenAI key stays with the backend and only goes to api.openai.com; redirects are rejected. Error bodies, frames and keys are not logged. `.env*` and `.local/` are ignored. The test server is for a single trusted local user, not a public deployment.

## Host handoff

`connectCameraEvents(window, { onVisual, onGesture })` adapts the development window's events. Pass `bridge.controls` to the host's controls seam; consume `onVisual` as approved context/output, never as authority or quiz state. For a separate frontend/server process, Bernard should carry the same event shapes over an authenticated transport; no cross-origin bridge is silently opened. Injecting another vision executor into the broader host is future work; the camera service currently uses the explicitly authorized Terra backend. `VisualResult` preserves evidence timestamps and provider usage; missing counts remain null. Suggestions are returned as observations text, not an unsupported claim of a verified activity taxonomy.

## Verify

`npm run check`, `npm run test:camera`, and `npm test`. Main UI/VoiceOS integration and physical hand accuracy/CPU/latency must be tested on Bernard's Mac. Synthetic/fake-camera tests verify plumbing, not perception accuracy. Expect occasional gesture misses; open palm is an aid, and the Stop buttons remain available.

## Contract

Implement `CameraInputConnection` from `contracts.ts`.

## Responsibilities

- Start and stop the camera.
- Capture a frame.
- Emit frame updates for downstream analysis.
- Handle permissions and hardware errors outside the UI.

Do not add rendering or browser UI code to this folder.

