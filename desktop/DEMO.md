# Presentation controls (0.1.4)

Quorum opens the original marble workspace by default. The four-chat presentation is available only through **Agent chats · demo**. All four sample agent conversations are visible with their assigned work and dependencies. Press **Run demo** for a short, repeatable animation: research and build run together, synthesis follows, then review. Replies, workload shares, and completion are explicitly simulated; no provider calls are made in demo mode.

Use **Open live workspace** for real connected-model runs. The presentation controls do not replace the routing algorithm.

To receive real voice instructions, install the `Quorum-VoiceOS` folder from Downloads in **VoiceOS → Settings → Agent Mode → Integrations → Install from folder**. Enable Quorum, then say “Tell Quorum to build a launch plan.” Its MCP tool opens the demo workspace and starts the sample work division using your instructions. Confirm the VoiceOS action card. You can also dictate into the message field.

The folder is included in the app under **Help → Connect VoiceOS**. Automatic VoiceOS registration is not claimed. No transcript hooks or model API keys are required by this bridge. VoiceOS’s own speech/account service still needs to work.

## Changed functions

- `DemoWorkspace.start` resets playback and accepts the presented request. Python parallel: assign `phase = 1`; Racket parallel: `(set! phase 1)`. UI pseudocode: `request -> reset -> show parallel branches`.
- Its timer advances five visible phases without calling AI providers. Python parallel: a timed state increment; Racket parallel: a timer callback updating state. UI pseudocode: `research + build -> synthesis -> review -> sample complete`.
- Its voice handler maps MCP open/submit/status/cancel calls onto demo state and reports simulated status explicitly. Python parallel: dispatch by action in a dictionary; Racket parallel: `case`. No execution approval or provider credentials cross this handler.
- `stateFor` maps each phase to the agent card’s Ready, Working, Waiting, or Done badge. Python parallel: conditional expressions; Racket parallel: `cond`.
- `QuorumApp` stores the demo/live choice and forwards voice commands to the active workspace. UI pseudocode: `demo ? presentation : liveWorkspace`. The live algorithm remains unchanged.
- The preload’s `openSetup` exposes only a fixed native action to show the integration folder. Python parallel: invoke one named callback; Racket parallel: invoke one allowed message handler. It does not expose a shell or filesystem API to the page.

Further testing was stopped at the user's request. Production compilation/package creation is required to produce the installed presentation app; it is not an end-to-end VoiceOS test.

## Voice handoff repair

The native window previously waited for a renderer-ready IPC signal which did not arrive. `start` now puts each authenticated voice command into the desktop service's inbox and waits for the window's acknowledgement. Python parallel: `await queue.submit(command)`; Racket parallel: send a message and wait on its reply channel. This removes the separate preload readiness dependency.

`enqueueVoice` validates IDs/actions, bounds pending work, and creates a reply promise with an explicit unknown-outcome timeout. Python parallel: a dictionary of futures; Racket parallel: a hash of reply channels. `nextVoiceCommands` delivers each entry once; Python: mark delivered before returning; Racket: update the entry before sending it. `finishVoiceCommand` resolves only a delivered entry and clears its timeout. Python: resolve a matching future; Racket: place the reply on the matching channel.

The desktop API adds three authenticated inbox actions. Its existing session cookie, origin check, and body-size limit remain in force. The renderer's voice effect polls this inbox, routes requests through the current live/demo handler, and acknowledges the result. UI pseudocode: `receive -> active workspace handler -> update chats -> acknowledge`. Network retries fetch new commands; they never resubmit delivered work. The preload now exposes only the fixed integration-folder action.

## Replacing a desktop build

Quit Quorum and replace the entire `.app` bundle when installing a new build. Do not merge the old and new `Contents/Resources/server` directories. Old Next route files can remain after a directory merge and take precedence over new generated files, leaving an old UI without the current voice handler. User data is outside the app bundle and survives replacement. The local installation was replaced as a complete bundle to remove this mixed-build failure.

## Restore the original workspace

`QuorumApp` now initializes `demoOpen` to false, so the marble interface renders on launch. The chat-board presentation requires an explicit click. UI pseudocode: `start -> marble workspace; optional chat button -> demo board`. Python parallel: `demo_open = False`; Racket parallel: `(define demo-open? #f)`. VoiceOS uses the existing live workspace handler until the optional presentation is opened.
