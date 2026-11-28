# VoiceOS capture plan

Status: proposal. The route and capability limits come from the static [VoiceOS findings](voiceos-findings.md); runtime behavior is confirmed in milestone C1. No integration, bridge, or capture service is implemented.

## Goal and ownership

Let a voice command to VoiceOS start a Quorum task, carrying approved context: the user's selected text and the files the user attached. Quorum then maps that into the external orchestration boundary. This package owns the VoiceOS integration, the bridge, and the capture service. It does not own planning, assignment, or work division; it consumes `OrchestrationAlgorithm.createPlan`.

Corrected direction: VoiceOS starts and calls Quorum's integration. Quorum does not call a VoiceOS API or MCP server.

## Architecture

```
User speech ──▶ VoiceOS host (ASR, agent, its own context capture → VoiceOS backend)
                  │  MCP over stdio: tools/call, notifications/cancelled
                  ▼
        Quorum VoiceOS integration           voiceos.integration.json + server (bridge)
                  │  local IPC (decision D3)
                  ▼
        Quorum capture service  ──▶  integration layer  ──▶  OrchestrationAlgorithm.createPlan (external)
          (validate, bound, stage)        │
                                          └──▶ executors / connection adapters ──▶ telemetry sink
```

- **Integration:** a `local-mcp` manifest plus a small MCP server. During development it lives in ignored `.local/voiceos/integration/`. A tracked source copy waits until the package and dependency changes are coordinated.
- **Bridge:** translates tool calls into capture requests and task commands, and maps results back to MCP results with a short glance card.
- **Capture service:** turns tool arguments into validated `CaptureItem`s ([proposal types](../../src/proposals/capture.ts)).
- **Integration layer:** builds the `UserRequest` (`source: 'voice'`) and attaches capture references through the mechanism agreed in decision D2.

## Proposed VoiceOS tools

| Tool | Kind | Arguments | Notes |
|---|---|---|---|
| `quorum_submit_task` | Acting (confirmation card) and `execution.mode: "background"` | See [request fields](#quorum_submit_task-fields) | The description routes only on an explicit "Quorum" mention. Returns a task ID plus a glance card. |
| `quorum_task_status` | Read-only | `task_id` | Must not declare a confirmation card |
| `quorum_cancel_task` | Acting (small confirmation) | `task_id` | Requests cancellation through the orchestration boundary (decision D4) |

### `quorum_submit_task` fields

These follow the request fields in `main`'s README (section 1) and still need agreement with the shared contracts.

| Field | Required | Filled by VoiceOS's AI with | Quorum treats it as |
|---|---|---|---|
| `instruction` | Yes | The requested work | Task text |
| `problem_description` | No | Its own description of what's on screen and the problem | Agent-supplied interpretation, not verified capture |
| `selected_text` | No | The exact selected text, only when the request refers to it | Selection with provenance `agent-supplied` |
| `attachments` | No | `attached_file_N` references | Approved, scoped file references after capture validation |
| `quality_percent` | No | A number 0–100 from natural speech ("keep it cheap" → low) | Converted to validated `preferences` weights; shown back in the plan |
| `preference` | No | A preset: `cheap`, `balanced`, or `best` | Mapped to exact, displayed weights; `quality_percent` wins if both are given |
| `destination` | No | Where the work should go ("my Google Doc", "a new file") | Quorum's workspace or an authorized external target; unsupported targets produce a question |
| `output_format` | No | The requested format ("as a PDF") | A supported export format (`outputFormat`); unsupported formats produce a question |

Missing or uncertain context produces a question rather than a guess.

Hooks are not needed for the MVP. The `transcript` permission exposes every utterance to the integration, so request it only if C1 shows that agent-supplied arguments are unusable.

## Capture rules

- Capture happens only inside a `quorum_submit_task` call that the user confirmed. Nothing is captured at startup or from hooks.
- **Selected text:** bounded by `QUORUM_CAPTURE_MAX_SELECTION_CHARS` and recorded with provenance `agent-supplied`. An empty or whitespace-only value counts as absent.
- **Attachments:** accept only paths inside VoiceOS's staging folder for this call (verified with `realpath`) or inside `QUORUM_CAPTURE_ALLOWED_ROOTS`. Reject symlink escapes, excluded names (`.env*`, `*.pem`, `*.key`, `.ssh/`, `.local/`, `credentials/`), files over `QUORUM_CAPTURE_MAX_FILE_BYTES`, directories, and unsupported types. Sniff the MIME type from content, because VoiceOS passes no type. Hash with SHA-256.
- **Storage:** content stays in memory by default. Persist under `.local/data/captures/<captureId>/` only when `QUORUM_CAPTURE_STORE_CONTENT=true`. `release(captureId)` deletes Quorum's copies. VoiceOS cleans up its own staging copies.
- **Logs and telemetry** contain capture IDs, counts, sizes, and error codes only: never text, paths, or file names.

## Cancellation and errors

- MCP `notifications/cancelled` for an in-flight `tools/call` aborts the capture or submit through an `AbortSignal`.
- After submission, cancellation goes through `quorum_cancel_task` and the orchestration cancel path (decision D4). The bridge never kills work it does not own.
- Results follow the VoiceOS rule: throw or return `isError` with a short, actionable message, and never claim success. If the outcome is unknown (a timeout after submission), report "unknown" and do not resubmit automatically.
- Partial capture (some attachments rejected) still submits only if the user confirmed partial context. Otherwise it fails with the list of rejected items.

## Context brief

VoiceOS interprets the spoken command. Quorum takes the command as VoiceOS understood it, plus the approved capture items, and builds one **request context brief** that every agent called for the request receives. The brief aims to be as small as possible without losing accuracy:

- It contains the instruction, the selected text when it was supplied, and a short index of attached files (reference ID, type, size, hash). It does not include full file contents.
- Agents fetch file contents by reference only when their work item needs them, instead of every agent receiving every file.
- It is built once per request and shared, so the context isn't re-sent separately for each agent.

How the brief is cut down per work item is a token-efficiency decision for the orchestration owner. This package produces the brief and serves file contents on demand.

## Camera gesture input (consumed, not built here)

The camera feature (`src/features/camera/`, owned by another contributor) will detect hand gestures locally. This package only consumes them. Gestures act as **controls**, not requests:

| Gesture (proposed) | Action |
|---|---|
| Thumbs up | Approve the pending confirmation (for example, `quorum_submit_task`) |
| Open palm | Cancel the pending confirmation, or request cancellation of the active task |
| Pointing | Reserved |

Rules:

- A gesture applies only while something is waiting on it (a pending confirmation or an active task) and expires after a short window. It never starts a task by itself.
- Events below an agreed confidence threshold are ignored, and a held gesture counts once.
- Approving anything that costs money (for example switching to `api-key` mode) still requires an explicit on-screen or spoken confirmation; a gesture alone is not enough.
- Only the gesture label, confidence, and timestamp reach this package: no frames, images, or landmarks.

Explanatory gestures ("make it this big") arrive as text-described `GestureSegment`s and are added to the context brief, marked as a guess; we ask the user when confidence is low. Full requirements for the camera owner: [camera gestures README](camera-gestures-README.md).

The event formats are proposed as `GestureEvent` and `GestureSegment` in [`src/proposals/capture.ts`](../../src/proposals/capture.ts), to agree with the camera owner. The existing `CameraFrame` contract has no gesture field.

## Decisions

| ID | Decision | Status |
|---|---|---|
| D1 | Is cursor, screen, or editor-document context required? VoiceOS cannot supply it. | **Decided:** not for now. Use the command as VoiceOS understood it, selected text, and attached files. Add an editor adapter later only if needed. |
| D2 | How do capture references reach orchestration? `UserRequest` has no attachment field. | Propose an optional `attachments` field of opaque references to the algorithm owner. Until agreed, use a side channel keyed by `UserRequest.id` (`RequestContextProvider`). Never put file contents in `text`. |
| D3 | Bridge process model | **Decided:** Quorum runs as its own app. The process VoiceOS starts only relays messages over a Unix socket in `.local/run/`, authenticated with a per-install token. Tasks keep running whether or not VoiceOS is running. |
| D4 | Task cancellation and status | Neither `OrchestrationAlgorithm` nor `AgentExecutor` exposes cancellation, status, or run IDs. Requires an execution-layer contract from the orchestration owner. |
| D5 | Tracked integration source and dependencies | **Decided:** add `@modelcontextprotocol/sdk` and `zod` on `bernard/claude` when implementation starts, and tell Codex beforehand so `package.json` and the lockfile aren't edited on both branches at once. Bun or Node is still open. |

## Milestones

1. **C1 — live probe:** install a throwaway probe integration from `.local/voiceos/probe/` that records argument *shapes* only (types, lengths, reference counts), never content. Verify: `clientInfo.version` and capabilities; whether the agent fills `selected_text`, and how faithfully on synthetic selections; the attach gesture and the `attached_file_N` substitution; whether pasted screenshots become attachments; delivery of `notifications/cancelled`; background-mode timing. Update the findings doc from **Static** or **Assumption** to verified.
2. **C2 — contract agreement:** agree D2/D4 with the orchestration owner and the telemetry boundary with Codex. Move the agreed types out of `src/proposals/`.
3. **C3 — bridge:** manifest, three tools, confirmation cards, glance cards, host-version gating. Use a stub backend.
4. **C4 — capture service:** validation, bounds, staging, release, redaction. Test with synthetic files in a temporary workspace.
5. **C5 — integration:** bridge → capture → `UserRequest` → `createPlan`, with cancellation and status through the agreed execution contract.
6. **C6 — hardening:** behavior when VoiceOS restarts mid-task, host-version downgrades, intent collisions with VoiceOS's Claude Code integration, and a user-facing privacy note.

## Acceptance checks

- With `QUORUM_CAPTURE_ENABLED=false` the tools respond with a clear "capture disabled" error and read nothing.
- Nothing is read before the user confirms `quorum_submit_task`. Read-only tools never trigger capture.
- An attachment whose real path is outside VoiceOS staging and the allowed roots, is a symlink escape, matches an excluded name, exceeds the byte limit, or is a directory is rejected with a specific error code.
- Selected text over the limit is rejected or explicitly truncated (as agreed) and always labeled `agent-supplied`.
- Cancelling during capture leaves no Quorum copies behind; `release` is idempotent.
- When the host lacks attachment substitution, unresolved `attached_file_N` strings fail clearly instead of being treated as paths.
- Logs, telemetry, and errors contain no selected text, file names, paths, or credentials (checked with synthetic canary strings).
- Requests that don't mention Quorum don't route to Quorum tools in the C1 probe utterance set.
- This package contains no planning, assignment, or work-division logic.
