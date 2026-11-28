# Camera: local gestures and on-demand vision

Camera.hybrid is the single integration branch. It follows main README sections 5, 3 and 2. CameraInputConnection is unchanged; browser.ts is acquisition-only and the development UI stays in dev/camera.

## Mac setup

Use Node 24 LTS and Chrome. Run npm ci, npm run camera:assets, and npm run camera. Open http://127.0.0.1:4317 on the same computer. The pinned MediaPipe runtime and model download during setup and are served locally thereafter.

## Vision executors and private configuration

The test page defaults to Local Ollama. Set QUORUM_CAMERA_VISION_MODEL in ignored .env.local to an already-installed vision-capable model. QUORUM_LOCAL_MODEL_URL defaults to http://127.0.0.1:11434. Only loopback HTTP(S) endpoints without URL credentials are accepted; redirects, cloud-backed model metadata and models without vision capability are rejected. The adapter does not install models or switch providers when unavailable.

OpenAI Terra is offered only when QUORUM_OPENAI_API_KEY exists in ignored .env.local. The user must explicitly select it and consent. Changing agents clears consent, stops the session and clears its text context. Keys stay on the backend and are never included in Git, browser responses or logs.

The test-page connections have explicit development IDs demo-local and demo-openai; they do not pretend to be registered agents. When registration reaches main, the host supplies its registered, connected, authorized vision agent to createVisionService({ executor, ledgerPath, learning? }). The VisionExecutor interface is in vision-executor.ts. The service itself has no provider fetch, key, model or URL. Trusted local executors declare billing: 'local'; other executors default to conservative paid-call reservations. There is no automatic fallback.

## Capture and retention

Open camera to enable preview and continuous LOCAL gesture detection. Choose the vision connection, describe the goal, consent for the session, then click Analyze now. One click captures one current JPEG or consumes one uploaded image and sends at most one analysis request. The service accepts 1–2 frames and rejects three. Upload alone never sends an image. No timers call analysis. No live mode, variant selection, heartbeat, timeline buffer, contact sheet or process-review control remains.

Temporary image references are released on completion/failure/cancellation. Uploaded previews are cleared when consumed. Only the previous observation text, capped at 2,000 characters, remains as session context. Stop camera & clear releases tracks and removes the upload and context. Hiding the tab also stops acquisition. No frames or video are written to disk.

Thumbs-up emits metadata only and cannot approve spending or answer quizzes. Open palm emits a cancel control through connectCameraEvents and cancels the current analysis. Held-pose deduplication and visible confidence remain. No identity, emotion, attention, sensitive-trait or grading inference is allowed. Learning requests are rejected before executor dispatch; QUORUM_CAMERA_LEARNING=true forces the service block.

## Cost and security

Sessions last five minutes, allow at most 60 explicitly requested calls, enforce five-second spacing and one in-flight request. Paid calls retain $0.50/session and $1 cumulative camera allowance. A $0.05 reservation is persisted before dispatch in .local/camera-budget.json; valid reported monetary cost replaces it. Unknown outcomes retain their reservation. Keep the ledger and run only one server against it. These are local camera guards, not an account-wide billing limit. Cancellation cannot reverse already billed provider processing. Local runs report costUsd null and provenance local, spend no monetary allowance and do not modify the paid ledger.

OpenAI's $1/M input and $5/M output constants are alongside pricingVersion 'openai-terra-list-2026-11' in executors.mjs. Provider token counts produce a list_price_estimate, not an actual invoice after credits. Each VisualResult includes executorId; metrics include cost provenance, pricingVersion when applicable, input/output tokens, latency, bytes and frame count. Unknown counts stay null. The executor contract also accepts actual, unknown and local provenance. No baseline comparison or savings percentage is invented.

JPEG dimensions are capped at 512 pixels per side, with bounded context/output. Fine text may require a closer capture. Uncertainty remains visible. OpenAI sets store:false, which does not guarantee zero provider retention. No automatic retries, external actions or provider switching occur.

The server remains loopback-only with Host/Origin checks, anti-CSRF token, CSP, asset allowlist, request-size bounds and safe fixed errors. Provider bodies, images and secrets are not logged. .env* and .local/ are ignored. This is a single-user development harness, not a public server.

## Handoff and verification

integration.ts exports VisualResult and connectCameraEvents(target, { onVisual, onGesture }). Its controls fit the host ControlSource seam. Camera output is approved task data, never authority or quiz state. Bernard owns MCP/registration/routing, Kenneth owns the main UI, Justin owns learning policy. No independent orchestration system is added.

Run npm run check, npm test, and npm run test:camera. Tests use injected executors/fetch fixtures and spend no API credits. Coverage includes explicit-action-only capture, no timer sends, three-frame rejection, injected execution, local failure without fallback, pricing provenance/version, consent/Learning, loopback restriction, rate/budget persistence, cancellation and gesture deduplication. Physical gesture accuracy and real local-model performance need testing on Bernard's Mac.
