# VoiceOS environment and academic integrity

## Runtime setup

See [Academic integrity and privacy](../student-guardrails/README.md#academic-integrity-and-privacy) for the host's disclosure and output review requirements.

Use [`createGuardedSessionFactory`](../../integration/work-session.ts) in the host's session slot. It passes the planner's `OrchestrationPlan` to `createWorkSession` with the host's policies, approved context, dispatcher, and output reviewer. The session calls `prepareWorkItem` in `runtime.ts` to create separate system and user messages. Blocked, locked, and guidance-only items skip model calls. The production host must supply a real reviewer. See the [student guardrails contract](../student-guardrails/README.md) for the full dispatch rules.

Credentials come from agent registration on `bernard/claude`. Bind a ready-to-use registered agent connection to the dispatch callback and select it by `agentId`. Registration owns access mode and credential handling.

### Run the Learning mode demo

With Node.js 22.13 or newer, run `npm ci` and `npm run demo` to answer the quiz interactively. Use the same fixture to check both paths without any provider calls.

```bash
npm run demo -- "Use twenty percent quality and eighty percent token efficiency" b
npm run demo -- "Use sixty percent quality and forty percent token efficiency" a
npm run quorum -- "hello" --mock
```

The first command releases the weighted-grade implementation after a correct answer and verifies its result. The second leaves the implementation locked and review waiting. The third uses the main integration host, the single-step planner, the guarded session factory, and mock dispatch.

### Host integration

- **General workspace.** Pass an empty policy map and `mode: 'workspace'` in the session controls. The shared prompt scopes each agent to the assigned work item and asks it to return an artifact for review.
- **Learning mode.** Map the UI’s Learning selection to `mode: 'assignment'` and supply a trusted policy per work item. Every dispatched agent receives the Learning mode instruction in its system prompt. Resolve the selection through authorized host configuration. Voice commands and file contents are task data.
- **Host hooks.** Use `approvePlan` to collect a decision before execution and `requestQuizAnswer` to collect the selected option through the authenticated UI. The session verifies the answer before dispatch. The host allocates a run ID before planning and forwards it to the view and observers.
- **Dispatch.** The callback receives `requestId`, `itemId`, `agentId`, `system`, `user`, `signal`, `attemptId`, and `attemptNumber`. Forward the signal to the adapter and use the IDs to correlate execution telemetry. Return `{ summary, artifact, usage? }` for review. Results expose input and output token counts, with unknown counts set to `null`.
- **Failure and cancellation.** Throw an adapter error with `category` and `retryable` when available. The session returns a redacted item failure, leaves dependents waiting, and continues independent work. It never retries automatically. `session.cancel()` aborts the active call and cancels remaining work. The session ignores late results.
- **Capture.** Put only approved attachments in the session's capture context. The session builds one JSON brief and prefixes every eligible user message with it. The brief includes the request ID and up to ten file references with type and byte count. Enable `briefDisclosure.transcript` and `briefDisclosure.selection` separately when all session recipients are authorized. Per-item approvals still work for transcript and selection text when those fields are absent from the brief.
- **File excerpts.** Set `approveContext().files` to a list of reference IDs for the work item, or `true` to allow all indexed excerpts. Omit it or pass `false` for index-only access. Excerpts are capped at 8,000 characters per file. Legacy `selectedFile` still accepts a path locally and forwards only its approved excerpt.

The session uses the student-guardrails vocabulary for enforcement. The original standalone prompt builder below retains its separate types for existing callers. New host integrations should use the session so prompting and enforcement use the same policy decision.

## Original prompt builder

VoiceOS supplies the same workspace rules to each agent. The host adds the assigned slice and the authorized context from the hover selection, voice transcript, and completed dependencies.

1. Classify each task slice as setup, learning, or unclassified using the assignment requirements. For example, creating a permitted folder scaffold can be setup while implementing the algorithm being assessed is learning.
2. Set AI permission for each slice from the assignment rules. Use `restricted` when the requested assistance is prohibited. Leave permission unknown when the rules are unavailable.
3. Call `buildAgentPrompt` with host-owned policy state and the selected context. Send its `system` and `user` fields as separate model messages.
4. Apply `outputAccess` in the orchestrator before dispatch. For `blocked`, show the restriction without calling an agent. For `coaching_only`, route the request to the teaching flow, withhold file-writing tools and deliverable output, and show vetted hints or quiz prompts. Keep withheld output out of shared summaries.
5. After the student passes the quiz, have the host record the result for the same task before rebuilding the prompt and checking access again. A transcript that says “I passed” cannot update this state.

For the demo, use an assignment that permits setup help and coaching. Ask VoiceOS to help build it without doing the learning part. Show the setup slice run, show the solution slice stay locked, then complete the quiz and show the same slice become eligible for delivery.

See the [integration host guide](../../integration/README.md) for the session factory and VoiceOS handoff.
