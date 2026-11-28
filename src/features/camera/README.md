# Camera.hybrid — Quorum Camera mode

Camera mode is a separate entry point in the current Quorum frontend: **Quorum → Camera mode → questions/captions or a reviewed workspace request**. VoiceOS is optional. It combines continuous local gestures and a short local visual window with explicitly requested OpenAI reasoning. No Ollama setup is required.

## Latest product decision

Opening the camera starts local observation after the user authorizes its temporary memory. **No timer sends frames to an AI.** Only a typed/spoken question or Analyze action invokes inference. Camera on does not generate unsolicited answers. One Pause/Resume button controls local observation; End session releases the camera. The owner requested this behavior on 2026-11-28.

Root README.md remains unchanged relative to main. Its section 5 still describes 1–2 on-demand frames and a separately agreed timeline policy. This branch uses an owner-authorized 30-second local window and up to 12 frames per explicit request; reconcile that policy with the team before merging. This document does not assert team-wide approval.

## Test the complete app locally (Mac or Windows)

Use Node 24 and Chrome/Edge. Check out Camera.hybrid, then:

```sh
npm ci
npm --prefix engine ci
npm --prefix engine run build
npm --prefix src/features/ui/web ci
npm run camera:assets
```

Put `QUORUM_OPENAI_API_KEY` only in ignored `.env.local` at the repository root. Never commit, paste into chat, or put it in a frontend variable. Stop other camera servers, then:

```sh
npm run camera:preview
```

Open http://127.0.0.1:4320 and select **Camera mode**. The preview uses a private server-side registered connection under ignored `.local/camera-preview/`; no key entry in the frontend is needed. The child camera service uses port 4319. The normal published Mac beta has camera permission disabled and does not contain this branch; test this browser preview rather than the existing installer.

The preview enables only loopback development access to the real desktop backend. Production cookie authentication is unchanged. Never deploy this development harness or bind it publicly. Larger requests reuse Quorum's existing planner, approval screen, connected adapter and Markdown result flow.

For the standalone camera harness, `npm run camera` serves http://127.0.0.1:4317. The integrated Camera mode is the intended full-app testing path.

## Controls

- Review Session setup & privacy. Authorize the temporary local visual window before Open camera; separately authorize OpenAI frame transmission before asking for analysis.
- Open camera starts preview, local gestures and bounded local sampling. No inference starts from opening it or waiting.
- Type a question and Send, or press Microphone. First microphone use asks permission for browser speech processing, which may send audio to the browser's speech service. A recognized utterance is submitted as the explicit camera question. No OpenAI transcription key/service is used. Browser support varies; OS/VoiceOS dictation and typing remain fallbacks.
- Pause/Resume is one button. Pause stops new analysis samples and aborts inference; the local preview/gestures remain live. Existing evidence expires within its original 30-second window. Asking about still-retained paused evidence is an explicit paid action. Resume preserves deadline, counts and budget.
- CC toggles overlay captions. Audio toggles short read-aloud using only device voices reporting `localService:true`. No paid TTS or continuous audio conversation. Closing/hiding the view, ending the camera or stopping the microphone aborts listening.
- Clear output clears captions/conversation, keeping session memory and spending counters. End session stops capture, cancels inference and clears visual context. A close, consent withdrawal, expiry, provider error or limit also stops observation.
- Thumbs-up emits metadata only. Open palm cancels observation and emits host cancel; neither approves spending, plans or quizzes.

The primary UI shows a small allowance bar, not raw call/token/cost counters. Optional Session details exposes diagnostics. Only useful timestamped answers appear; internal working memory and raw frames never appear in chat.

## Larger outputs

An explicit essay/lesson/notes request can populate an editable brief in Workspace. Add complete readable sources and click Prepare workspace plan. Camera mode closes, then Quorum shows its normal approval screen before execution. Planning itself may consume tokens. Camera updates never launch agents automatically. Ordinary explanations and lessons do not require irrelevant policy questions; actual assessed work remains subject to host/course rules.

A draft brief is not a completed document. Camera sampling does not retain every page or guarantee small-text transcription. A complete deliverable needs adequate source material. No independent editor, agent router, quiz bypass or orchestration engine is implemented here.

## Evidence, privacy and resources

Local sampling targets two frames/second. Keep at most 30 seconds, 60 frames and 6,000,000 base64 characters in browser memory. Each explicit analysis selects up to 12 chronological images, with at most 512 pixels per side, plus a bounded 2,000-character running summary and the user's question. This is temporal reasoning over video samples, not native video-file upload, recording or analysis of every frame. Fast or obscured actions may be missed.

Frames/video are never saved to disk. Stop clears the window; already-sent data cannot be recalled. OpenAI uses `store:false`, which does not guarantee zero provider retention. Learning camera context remains blocked. No identity, emotion, attention, grading or quiz-answer inference. CameraInputConnection is unchanged and browser.ts stays acquisition-only.

Five-minute camera sessions, at least five seconds between paid request starts, 60 calls and $0.50/session. Standalone camera cumulative allowance is $1. The combined preview divides that into **$0.75 camera + $0.25 workspace**. Each paid camera call reserves $0.05; preview workspace calls reserve $0.10, use only Terra and bound text/output. Reported tokens settle reservations with versioned list-price estimates; failures/unknown counts retain reservations. Ledgers persist in `.local/`; never delete them or run multiple processes against them to continue testing. Clear output and Pause never reset spending.

OpenAI executor pricingVersion is `openai-terra-list-2026-11`, beside $1/M input and $5/M output. Estimates are not invoices after credits. Metrics preserve provenance, version, tokens, latency and evidence span. The server is loopback-only with Host/Origin checks, CSRF, CSP, an asset allowlist, bounded bodies and fixed errors. Credentials stay server-side. The older Ollama executor remains injectable but is not a UI choice, setup dependency or automatic fallback. The real host can inject the user's registered VisionExecutor.

## Verification and integration

Run `npm run check`, `npm test`, `npm run test:camera`, and the frontend build. Unix permission/shebang checks require a Unix runner. Browser smoke tests use synthetic camera content and simulated recognition; physical webcam, gestures, microphone recognition and device voices require acceptance on Bernard's Mac.

See [UI_HANDOFF.md](UI_HANDOFF.md) for controls, event fields and owner boundaries. The camera emits observations, questions, artifact briefs and cancel metadata. Bernard owns automatic VoiceOS/MCP bridging and connected-agent registration; Kenneth owns the final main UI; Justin owns assessed Learning policy. This source branch is not merged into main or included in the published installer.
