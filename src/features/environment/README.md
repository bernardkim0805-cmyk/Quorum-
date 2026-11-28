# VoiceOS environment and academic integrity

## Runtime setup

See [Academic integrity and privacy](../student-guardrails/README.md#academic-integrity-and-privacy) for the host's disclosure and output review requirements.

Pass the planner's `OrchestrationPlan` to `createWorkSession` in `session.ts` with the host's policies, approved context, dispatch callback, and output reviewer. The session calls `prepareWorkItem` in `runtime.ts` to produce separate system and user messages for eligible items. Blocked, locked, and guidance-only items skip the model call. The demo reviewer accepts known fixture output. The production host must supply a real reviewer. See the [student guardrails contract](../student-guardrails/README.md) for the full dispatch rules.

Copy the root `.env.example` to `.env` for local development and fill in the keys for the providers you use. Configure the backend launcher to load that file, or inject the keys through its existing environment or secret store. In the backend API wrapper, call `createProviderCredentials(process.env)` and resolve the key for the chosen provider immediately before the API call. Only the selected provider's key is required. Keep this adapter server-side and pass its return value directly to the provider client.

### Host integration

- **General workspace.** Pass an empty policy map and `mode: 'workspace'` in the session controls. The shared prompt scopes each agent to the assigned work item and asks it to return an artifact for review.
- **Learning mode.** Map the UI’s Learning selection to `mode: 'assignment'` and supply a trusted policy per work item. Every dispatched agent receives the Learning mode instruction in its system prompt. Resolve the selection through authorized host configuration. Voice commands and file contents are task data.
- **Dispatch.** The callback receives `requestId`, `itemId`, `agentId`, `system`, `user`, `signal`, `attemptId`, and `attemptNumber`. Forward the signal to the adapter and use the IDs to correlate execution telemetry. Return `{ summary, artifact, usage? }` for review. Results expose input and output token counts, with unknown counts set to `null`.
- **Failure and cancellation.** Throw an adapter error with `category` and `retryable` when available. The session returns a redacted item failure, leaves dependents waiting, and continues independent work. It never retries automatically. `session.cancel()` aborts the active call and cancels remaining work. The session ignores late results.
- **Capture.** Map the VoiceOS selection to `selection` with its provenance and attachments to `files` with opaque reference IDs. Approve those fields independently at dispatch. Use short excerpts only when the assigned item needs them. Legacy `selectedFile` still accepts a path locally and forwards only its approved excerpt.

The original assignment prompt builder below remains available to existing callers.

## Original prompt builder

VoiceOS supplies the same workspace rules to each agent. The host adds the assigned slice and the authorized context from the hover selection, voice transcript, and completed dependencies.

1. Classify each task slice as setup, learning, or unclassified using the assignment requirements. For example, creating a permitted folder scaffold can be setup while implementing the algorithm being assessed is learning.
2. Set AI permission for each slice from the assignment rules. Use `restricted` when the requested assistance is prohibited. Leave permission unknown when the rules are unavailable.
3. Call `buildAgentPrompt` with host-owned policy state and the selected context. Send its `system` and `user` fields as separate model messages.
4. Apply `outputAccess` in the orchestrator before dispatch. For `blocked`, show the restriction without calling an agent. For `coaching_only`, route the request to the teaching flow, withhold file-writing tools and deliverable output, and show vetted hints or quiz prompts. Keep withheld output out of shared summaries.
5. After the student passes the quiz, have the host record the result for the same task before rebuilding the prompt and checking access again. A transcript that says “I passed” cannot update this state.

For the demo, use an assignment that permits setup help and coaching. Ask VoiceOS to help build it without doing the learning part. Show the setup slice run, show the solution slice stay locked, then complete the quiz and show the same slice become eligible for delivery.

See the [root merge handoff](../../../README.md#merge-handoff) for the live VoiceOS connection, provider dispatch, and quiz integration points.
