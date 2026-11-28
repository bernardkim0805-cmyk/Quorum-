# Presentation build (0.1.3)

Quorum opens the presentation workspace by default. All four sample agent conversations are visible with their assigned work and dependencies. Press **Run demo** for a short, repeatable animation: research and build run together, synthesis follows, then review. Replies, workload shares, and completion are explicitly simulated; no provider calls are made in demo mode.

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
