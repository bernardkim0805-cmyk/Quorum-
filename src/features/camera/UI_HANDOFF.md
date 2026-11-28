# Camera mode handoff — Kenneth / Bernard

Quorum's existing frontend is preserved. The only normal-view addition is the Camera mode entry point. The camera opens as a separate video surface and returns to the same view when ended. All work remains on Camera.hybrid and its isolated testing worktree, not main.

## Latest requested UX

Opening Camera mode starts the local camera immediately. No app setup form, checkbox gate, default chat/sidebar, uploads, API settings or second start action. Browser/OS camera and microphone permission prompts remain mandatory and cannot be bypassed. The user explicitly opens this mode for local observation, then asks a question to authorize the configured vision request. Server consent/Workspace checks remain enabled.

The floating bar contains exactly three icon buttons:

| Button | Behavior |
|---|---|
| Pause / Resume | One toggle. Freeze playback and disable video track, suspend local frame capture and cancel pending inference. Resume the same session/deadline/quota. |
| Microphone | Record microphone audio, then transcribe through the protected OpenAI backend and submit the spoken question. Click again to send; at most 20 seconds. The typed field is always visible. |
| End | Stop/release video and microphone, cancel inference, discard the local window, and return to unchanged Quorum. |

A labeled Session allowance indicator sits in the upper-right video area; no costs/call counts/technical text in the view. Captions float above the call bar. Smooth entrance, loading, listening pulse, caption and button feedback match Quorum's rounded surfaces and restrained colors. Respect reduced-motion preferences. The typed question field stays visible; Enter sends; Escape ends; Ctrl+Backspace clears captions. Do not show a sidebar until the user explicitly requests a longer output.

The long-output review panel appears only for an explicit document/lesson request. Review its brief, add essential source facts, then choose Review plan in Quorum. Reuse the existing backend plan approval and Markdown result. No observations launch agents automatically. A brief is not a completed document; camera sampling cannot guarantee all pages were captured.

## Behavior and boundaries

Only local capture/gesture detection runs continuously. No timer invokes a provider. Each explicit question selects at most twelve chronological images from the bounded local window. No identity, emotion, attention, grading, protected-quiz answering or assessed unlocks. Learning camera context remains blocked. Ordinary explanations and lessons are permitted without unrelated policy questions.

CameraInputConnection and browser.ts acquisition stay unchanged. Same-origin parent/iframe messages validate origin and source; only state, captions, explicit questions and artifact briefs cross the presentation boundary. VisionExecutor injection, existing ControlSource, fixed errors, key isolation, CSRF/CSP and loopback-only access remain. The host owns agent registration, broader VoiceOS bridging and policy decisions.

Thirty seconds / sixty frames / six MB of local memory, 512-pixel images, five-minute sessions and five-second minimum paid-call cadence. The combined preview reserves $0.75 camera + $0.25 workspace, with conservative persistent ledgers. No key in frontend code. No frames/video saved. Provider retention rules apply. Do not run duplicate servers or delete/alternate ledgers to evade the allowance.

Use npm run camera:preview and http://127.0.0.1:4320. Clicking Camera mode will request native device permission if needed. Test auto-open without app prompts, no API sends while idle, voice/typed questions, Pause disabling tracks, Resume, End releasing tracks, captions and on-demand longer-output review. Actual microphone and gesture testing on Bernard's Mac is still required. The published installer is not updated by these source changes.

Root README stays identical to main; the team's earlier two-frame/timeline policy still needs reconciliation before merge. Do not merge main without team review.


### Current speech/backend update

Galaxy is the camera preview's default, with the real desktop/API backend still enabled. A preview-only environment flag suppresses the presentation-demo landing page; main is untouched. The question field is always visible.

Microphone uses MediaRecorder and server-side OpenAI `gpt-transcribe`; no browser SpeechRecognition or typing fallback activation. Click mic, speak, click again to send (20-second cap). The server validates bounded mono 16-kHz WAV, rejects silence, and keeps speech under the camera ledger/call/budget/cancellation controls. Each audio attempt reserves $0.01 and reports versioned duration-based estimates; unknown failures retain reservations. No audio saved. Mic capture stops on Pause/End/hide. Native browser/OS microphone permission remains necessary.
