# Camera.hybrid — Quorum Camera mode

Camera mode is a separate entry point in the current Quorum frontend: **Quorum → Camera mode → questions/captions or a reviewed workspace request**. VoiceOS is optional. It combines continuous local gestures and a short local visual window with explicitly requested OpenAI reasoning. No Ollama setup is required.

## Latest product decision

Opening the camera starts local observation as the explicit Camera mode action. **No timer sends frames to an AI.** Only a typed/spoken question or Analyze action invokes inference. Camera on does not generate unsolicited answers. One Pause/Resume button controls local observation; End session releases the camera. The owner requested this behavior on 2026-11-28.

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

## Camera mode interaction

Clicking Camera mode opens the video and starts local capture immediately. There is no app setup form, checkbox gate, default conversation/sidebar or additional Open camera button. The browser/operating system still controls mandatory camera and microphone permission prompts; those cannot be bypassed. Opening the mode is the explicit local observation action; asking a question authorizes that question's configured OpenAI analysis. The backend still enforces session consent fields, Workspace-only access, cancellation and spending limits.

The floating call bar has exactly three icon controls: Pause/Resume, Microphone, and End. Pause freezes playback, disables the video track, suspends local sampling and aborts pending analysis. Resume re-enables the track and preserves the existing deadline and quotas. End releases the camera and microphone, clears temporary visual context and returns to the existing Quorum view.

Microphone now uses real MediaRecorder capture and protected server-side OpenAI transcription, replacing browser SpeechRecognition. Click to record, speak, then click again to send; recording stops automatically after 20 seconds. The text field is always visible. Browser/OS microphone permission is still required; Escape ends the session. Captions appear over the video; short answers use a local device voice when available. No provider TTS fallback is used. Ctrl+Backspace clears visible captions without resetting spending or working memory.

Only a small labeled Session allowance indicator is visible in the upper-right corner. No token counts, dollar amounts or diagnostics are displayed in Camera mode. The camera fills the view, with subtle entrance, loading, listening, answer and button feedback, respecting reduced-motion preferences. Larger outputs appear only when explicitly requested, in a temporary review panel; the default view remains video and the call bar.

No timer invokes AI. The window samples locally, and only a spoken/typed question sends up to twelve selected frames. Open palm pauses/cancels and emits host cancel metadata; thumbs-up grants no spending or quiz approval. Learning camera context remains blocked.
## Larger outputs

An explicit essay/lesson/notes request can populate an editable brief in Workspace. Add complete readable sources and click Review plan in Quorum. Camera mode closes, then Quorum shows its normal approval screen before execution. Planning itself may consume tokens. Camera updates never launch agents automatically. Ordinary explanations and lessons do not require irrelevant policy questions; actual assessed work remains subject to host/course rules.

A draft brief is not a completed document. Camera sampling does not retain every page or guarantee small-text transcription. A complete deliverable needs adequate source material. No independent editor, agent router, quiz bypass or orchestration engine is implemented here.

## Evidence, privacy and resources

Local sampling targets two frames/second. Keep at most 30 seconds, 60 frames and 6,000,000 base64 characters in browser memory. Each explicit analysis selects up to 12 chronological images, with at most 512 pixels per side, plus a bounded 2,000-character running summary and the user's question. This is temporal reasoning over video samples, not native video-file upload, recording or analysis of every frame. Fast or obscured actions may be missed.

Frames/video are never saved to disk. Stop clears the window; already-sent data cannot be recalled. OpenAI uses `store:false`, which does not guarantee zero provider retention. Learning camera context remains blocked. No identity, emotion, attention, grading or quiz-answer inference. CameraInputConnection is unchanged and browser.ts stays acquisition-only.

Five-minute camera sessions, at least five seconds between paid request starts, 60 calls and $0.50/session. Standalone camera cumulative allowance is $1. The combined preview divides that into **$0.75 camera + $0.25 workspace**. Each paid camera call reserves $0.05; preview workspace calls reserve $0.10, use only Terra and bound text/output. Reported tokens settle reservations with versioned list-price estimates; failures/unknown counts retain reservations. Ledgers persist in `.local/`; never delete them or run multiple processes against them to continue testing. Clear output and Pause never reset spending.

OpenAI executor pricingVersion is `openai-terra-list-2026-11`, beside $1/M input and $5/M output. Estimates are not invoices after credits. Metrics preserve provenance, version, tokens, latency and evidence span. The server is loopback-only with Host/Origin checks, CSRF, CSP, an asset allowlist, bounded bodies and fixed errors. Credentials stay server-side. The older Ollama executor remains injectable but is not a UI choice, setup dependency or automatic fallback. The real host can inject the user's registered VisionExecutor.

## Verification and integration

Run `npm run check`, `npm test`, `npm run test:camera`, and the frontend build. Unix permission/shebang checks require a Unix runner. Browser smoke tests use synthetic camera content and simulated recognition; physical webcam, gestures, microphone recognition and device voices require acceptance on Bernard's Mac.

See [UI_HANDOFF.md](UI_HANDOFF.md) for controls, event fields and owner boundaries. The camera emits observations, questions, artifact briefs and cancel metadata. Bernard owns automatic VoiceOS/MCP bridging and connected-agent registration; Kenneth owns the final main UI; Justin owns assessed Learning policy. This source branch is not merged into main or included in the published installer.



## Galaxy default and microphone implementation

The camera preview now starts on the original live galaxy homepage. NEXT_PUBLIC_QUORUM_DESKTOP stays enabled for real API execution; a separate NEXT_PUBLIC_QUORUM_CAMERA_PREVIEW flag suppresses only the presentation-demo default. No styles or normal workspace flow were changed.

The browser SpeechRecognition path was removed. The microphone records with MediaRecorder, converts at most 20 seconds to mono 16-kHz PCM WAV, and sends that bounded clip through the existing CSRF-protected loopback backend. The server independently validates format/duration and rejects silence. `gpt-transcribe` receives the audio using the private server key; a successful transcript becomes the explicit visual question. Recording is aborted on Pause, End, tab hiding or component disposal. Audio is not written to disk, and no provider retries or model fallback occur. Browser/OS permission is required.

Speech shares the same persistent camera ledger, call count, session/cumulative caps and cancellation controller. Each transcription reserves $0.01 before dispatch; known duration is settled at a versioned list-price estimate of $0.0045/minute (`openai-gpt-transcribe-list-2026-11-28`). Unknown/failed attempts retain the reservation. Vision can follow its transcript immediately while retaining the existing vision cadence limit. Both provider calls count toward the 60-call limit. Provider audio-retention rules apply; no zero-retention claim is made. [OpenAI transcription API](https://developers.openai.com/api/docs/guides/speech-to-text), [model pricing](https://developers.openai.com/api/docs/models/gpt-transcribe).
