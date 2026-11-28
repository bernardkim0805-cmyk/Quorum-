# Camera video-session handoff — Kenneth / Bernard

The owner requested temporal camera help on 2026-11-28. This branch keeps local gestures and bounded OpenAI observation. Root README section 5 still describes an earlier on-demand-only policy; the team must reconcile that scope before merge. Do not silently treat this as team policy approval.

## User workflow

| Control | Effect | Preview / gestures | Cloud / retention |
|---|---|---|---|
| Open camera | Ask browser permission and show active indicator | On, local | No API calls |
| Start observing my process | Requires transmission and observation consent | On | Sample twice/second; up to 12 chronological frames per analysis, at least 5 seconds between call starts |
| Ask / Enter | Type or dictate a question while watching; Shift+Enter adds a line | Continues | Queue the latest question for the next permitted analysis; no extra budget or overlapping call |
| Pause observation | Stop adding analysis samples; abort current inference | Remains on, local | No automatic sends. Existing evidence expires within its original 30-second capture window |
| Ask while paused | Explicitly analyze the remaining frozen evidence | Remains on | One request under the same cadence and budget; disabled after evidence expires |
| Resume | Continue the same session | On | Original 5-minute deadline, call count and budget remain |
| Stop session / cancel | Abort inference and clear frames, pending questions and working memory | Remains local | No automatic sends; cannot recall data already sent |
| Stop camera & clear | Stop session, release webcam tracks, discard upload and clear output | Off | No further capture or analysis |
| Clear output | Remove visible answers/captions; suppress pre-clear in-flight text | Unchanged | Preserve memory, consent and spending counters; not a budget reset |
| Upload image | Prepare one image and stop prior observation | Local preview may remain | Upload itself never sends; Ask or Analyze now sends one prepared image |
| Open palm | Cancel observation and emit host cancel control | Remains local | Never authorizes spending |
| Thumbs-up | Emit gesture metadata | Unchanged | Never approves a plan, spending, or quizzes |

Consent withdrawal, hiding/closing the tab, changing the session goal, provider error, expiry or budget exhaustion stops observation. Continuous gestures remain local while preview is on. This is sampled video, with a fallible text summary across windows; it cannot guarantee every action or read every page.

## Presentation

Use a short timestamped caption for a useful update or direct answer, with material uncertainty only. `presentation.kind === 'unchanged'` is quiet. Deduplicate updates; repeated explicit questions can have separate answers. Keep usage in a compact indicator/details area and internal `presentation.memory` out of subtitles. Clear output never clears the private cost ledger.

Long essay/lesson/notes requests emit `artifactRequest` only when the user explicitly asks. Show a draft request in the workspace side panel; let the user review missing sources/course requirements and explicitly submit through Quorum's existing request composer and plan approval. An artifact brief is not a completed document. Do not automatically launch agents on every camera update or claim all shown notes were captured. Supply full readable source text for complete documents.

Ordinary explanations and study help are allowed. Preserve actual host Learning/quiz/assessment gates, identity/emotion/attention restrictions, and no gesture-based unlocks. The camera does not classify every school-related request as forbidden.

## Integration contract

`connectCameraEvents` accepts onVisual, onGesture, onState and onArtifactRequest. The existing ControlSource remains unchanged. VisualResult adds questionId, stale, presentation and artifactRequest; evidence contains timestamps only. Browser acquisition and CameraInputConnection are unchanged.

The local service exposes CSRF-protected POST `/session`, `/analyze`, `/pause`, `/resume`, `/stop`, `/question` and `/result`. `/question` accepts session id, text and informational source (`ui` or `voiceos`), returning questionId. It makes no provider call. `/result` accepts id/questionId and returns pending/ready with a safe short-result projection. Retain the latest ten correlated answers only within the bounded session. Source labels are not proof of authorization. The real host must provide authenticated policy/capability checks and an injected registered VisionExecutor.

For voice, a user can dictate into the focused question field with VoiceOS and press Ask. Direct automatic VoiceOS question forwarding/replies require Bernard's MCP adapter. Quorum captions work without that adapter. Optional test-page read-aloud uses only browser voices reporting `localService: true`; it captures no microphone/audio and makes no TTS API request. This is not a continuous audio conversation implementation.

## Privacy and usage

OpenAI key lives only in ignored `.env.local` on the server. No browser API key, raw-frame history, recording or disk captures. 30 seconds / 60 frames / 6 MB in-memory window; maximum 12 frames per call, 512-pixel sides. Provider retention rules still apply (`store:false` does not guarantee zero retention). Five-minute session, 60 calls, $0.50/session and $1 cumulative camera allowance; unknown/aborted paid attempts retain a $0.05 reservation. These limits cover camera inference, not separate workspace-agent runs. Workspace planning/execution needs its own approval and budget controls.

## Acceptance on Bernard's Mac

Node 24, `npm ci`, `npm run camera:assets`, a private `QUORUM_OPENAI_API_KEY` in `.env.local`, then `npm run camera`. Open http://127.0.0.1:4317 in Chrome/Edge. No Ollama needed. Start with a harmless project and two short questions. Verify no requests before Start/Analyze, ask while observing, Pause (no automatic sends), Ask while paused, Resume, Clear output (counters unchanged), Stop session (local preview remains), and Stop camera (OS camera indicator goes off). Check physical thumbs-up and open palm. Never share the key or delete `.local/camera-budget.json` to bypass the allowance.

## Quorum Camera mode

The integrated frontend opens Camera mode as a separate view from the normal request flow. Its right panel shows the current answer and an editable workspace request. An explicit artifact request fills that draft; only the user clicks Prepare workspace plan. The existing real backend performs planning, normal plan approval, execution and Markdown output. Closing the camera view releases its iframe and camera. No automatic agent dispatch from captions. The browser preview command and separate $0.75/$0.25 allowances are documented in the camera README. The already-published desktop installer still has camera permissions disabled; this handoff is source/browser-preview work, not an updated signed installer.

## Call-style layout and voice controls

Camera mode now uses a large camera stage with overlay captions and a bottom call bar. Conversation and Workspace are tabs in the side panel. Session setup/privacy controls collapse after observation starts. End session releases the webcam; Pause suspends observation but keeps a local preview. Clear output clears the conversation/captions without resetting context or spending counters.

The Conversation field supports typing, Enter to Send, optional browser speech recognition, and optional local-voice read-aloud. Speech recognition starts only after separate voice consent and a microphone button press, stops after one utterance or 30 seconds, and fills an editable draft. It never automatically submits recognized words to an AI. Browser recognition may send audio to the browser vendor's speech service and may be unavailable; its disclosure is separate from OpenAI frame consent. No OpenAI transcription endpoint or additional API key is used. Closing/hiding camera mode, ending the camera or revoking voice consent aborts listening. Use OS/VoiceOS dictation or typing when recognition is unavailable. Physical microphone and local read-aloud need manual acceptance on the target browser.
