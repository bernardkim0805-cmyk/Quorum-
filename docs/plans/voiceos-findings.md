# VoiceOS integration findings

Status: static investigation of the installed VoiceOS desktop app (bundle `com.voiceos.app`, version 0.1.43, macOS) on 2026-11-28. No integration was installed, no tool was called, and no VoiceOS code was executed. Runtime behavior still needs the live probe in [capture milestone C1](voiceos-capture.md#milestones).

Machine-specific details (paths, local settings that affect capture) are recorded in ignored `.local/voiceos/capability-map.md`.

## Summary

- **The integration direction is reversed from the earlier plan.** VoiceOS is the MCP *client*. Third parties extend it by installing an integration folder: a `voiceos.integration.json` manifest plus an MCP server, which VoiceOS starts and calls. There is no evidence of a VoiceOS API or VoiceOS-hosted MCP server for Quorum to call. The `VOICEOS_API_*` and `VOICEOS_MCP_*` placeholders describe a route that does not exist.
- **Quorum's route is a VoiceOS integration.** It can be a `local-mcp` server (stdio, spawned by VoiceOS) or a `remote-mcp` server (an http(s) URL). Its tools forward requests into Quorum.
- **Custom tools receive little context:** tool arguments filled in by the VoiceOS agent, staged copies of files the user attached in the same turn, and injected preference values. Opt-in hooks add the raw transcript and the frontmost app's bundle ID and name.
- **Not available to custom tools:** cursor or caret position, selection ranges, host-read selected text, screenshots, window text, the accessibility tree, the active document path, and the desktop file picker (official VoiceOS apps only).

## Evidence levels

| Level | Meaning |
|---|---|
| **Documented** | Stated in the author guide VoiceOS generates for new integrations (Integration Studio scaffold `AGENTS.md`, which calls itself "the whole contract"). |
| **Static** | Seen in the host's main-process code or bundled integrations but not in the author guide. Treat as unstable across VoiceOS versions. |
| **Assumption** | Plausible from the code, but depends on agent or runtime behavior that has not been observed. |
| **Missing** | No path to a custom integration was found. |

## Integration route

| Aspect | Finding | Level |
|---|---|---|
| Package | Folder with `voiceos.integration.json` (schema version 1) and a server; install via Settings → Agent Mode → Integrations → Install from folder; **Reload** after edits | Documented |
| Runtimes | `local-mcp` `{command, args}` over stdio with the integration folder as cwd; `remote-mcp` `{url}` (http/https only); `hosted` is rejected ("VoiceOS doesn't run yet") | Static |
| Bundled examples | 8 integrations, all `local-mcp` running `bun server.ts` with a Bun runtime inside the app | Static |
| Server SDK | Scaffold uses `@modelcontextprotocol/sdk` (`McpServer`, `StdioServerTransport`) and `zod`; `bun verify.ts` smoke-tests over stdio | Documented |
| Manifest fields | `id`, `version`, `name`, `runtime`, `auth` (`none` / `oauth2` / `apiKey` fields), `permissions`, `preferences`, `tools`, `hooks`, `intents`, `asr` vocabulary | Static (tools/auth/permissions documented) |
| Permissions | `network` (domain list), `notify`, `background`, `store` (`quotaKb`), `webhook`, `transcript` (`scope`: `agent` / `dictation` / `all`) | Static |
| Tool fields | snake_case `name`, `description` (routing rule for the model), `inputSchema`, `confirmation` card for acting tools, `execution.mode` `sync` / `background`, `uiCallable`, `disabled`, `visibility` | Documented |
| Secrets | `preferences` and `auth.apiKey` fields are injected as env vars for `local-mcp`; for `remote-mcp` they are sent as `x-voiceos-pref-<name>` headers | Documented (env) / Static (headers) |
| Host capabilities at `initialize` | `experimental["voiceos/widgets"]` (UI limits), `["voiceos/reminders"]`, `["voiceos/setup"]`; `["voiceos/desktop"]` only for official apps; host version in `clientInfo.version` | Static |
| Server → host requests | `voiceos/reminders/trigger` (needs `notify`) | Documented |
| Host → server | `voiceos/reminders/action`; `notifications/voiceos/refresh_intent_values`; bundled servers handle standard `notifications/cancelled` | Documented / Static |
| Safety checks | Acting tools need a confirmation card. The host rejects a call if the tool's definition or confirmation policy changed after the agent selected it. Integrations stored in iCloud folders are skipped. Exact intent-utterance collisions between integrations are detected. | Documented / Static |
| Limits | Non-widget result envelope 32,000 chars; widget HTML and hook views 300,000 chars; widget data 16,384 chars; work over 20 s should use `execution.mode: "background"` plus the `background` permission | Documented |

## Context capabilities for custom tools

| Capability | Level | Mechanism | Notes |
|---|---|---|---|
| Spoken request | Documented | The VoiceOS agent picks a tool and fills its `inputSchema` arguments | The model may paraphrase; this is not the raw transcript |
| Raw transcript | Static | `transcript` hook | See [Hooks](#hooks). Requires the `transcript` permission. The user can disable hooks per integration. |
| Frontmost app | Static | `frontmostApp: {bundleId, name}` in transcript, dictation, and preToolUse hook payloads; hooks can filter by `apps` bundle IDs | Not included in ordinary `tools/call` |
| Selected text | Assumption | The host reads the selection (`selection-reader` helper) and, with *Context awareness* on (default), sends it to VoiceOS's own backend for its agent | A tool receives it only if the agent copies it into an argument such as `selected_text`. Fidelity, truncation, and reliability are unknown (probe C1). |
| Cursor/caret or pointer position | Missing | Caret bounds are used internally for screenshots and overlays | No tool or hook field |
| Screenshots / screen content | Missing | Host captures the cursor's display for its own agent ("Ask about your screen") | Not forwarded to integrations. Whether a pasted screenshot becomes a turn attachment is untested (C1). |
| Window text, accessibility tree | Missing | Sent over gRPC to VoiceOS's backend | — |
| User-attached files | Static | The agent passes `"attached_file_N"` strings anywhere in the tool arguments. Before `tools/call`, the host copies those files to a private staging folder (dir mode 0700, file mode 0600) under VoiceOS's user data and replaces each reference with the copy's absolute path. | Only files attached during the current turn. The tool receives a path only: no name or MIME type. The user-facing attach gesture is untested (C1). |
| File picker / open file | Missing | `voiceos/desktop/pickFiles`, `openFile`, `openAppLink` reply "Only VoiceOS's Official apps can use VoiceOS's desktop helpers" | — |
| Active editor document or workspace | Missing | — | Needs a Quorum-owned adapter if required |

## Hooks

Hooks are declared in the manifest under `hooks`, require the `transcript` permission, and are implemented as reserved MCP tools with the single argument `payload_json` (a JSON string). The return value is a JSON text result. Hooks are skipped for draft integrations and for three bundled integration IDs. All of this is **Static**: the author guide mentions only that "pre/post hooks apply".

| Hook | Tool name | Payload (`hookApiVersion: 1`) | Budget | Can return |
|---|---|---|---|---|
| `transcript` | `voiceos_hook_transcript` | `transcript`, `source`, `detectedLanguage`, `audioDurationMs`, `sessionId`, `frontmostApp` | 500 ms shared by all subscribers | `decision` (`continue` / `handled` / `block`), `updatedText` (≤ 8,000), `additionalContext` (≤ 2,000 each, 4,000 total), `responseText`, `view` |
| `dictation` | `voiceos_hook_dictation` | `text`, `rawTranscript`, `detectedLanguage`, `targetApp`; requires an `apps` filter | 250 ms | `decision`, `updatedText` |
| `preToolUse` | `voiceos_hook_pre_tool_use` | `toolName`, `args`, `frontmostApp`; own server's tools only | 2 s | `block`, `updatedArgs`, `requireConfirmation`, `reason` |
| `postToolUse` | `voiceos_hook_post_tool_use` | `toolName`, `args`, `result`; own server only | 2 s | `updatedResult` (≤ 256,000) |
| `turnComplete` | `voiceos_hook_turn_complete` | `sessionId`, `transcript`, `responseText`, `tools` | fire-and-forget, 10 s | ignored |

## Implications for Quorum

1. Model the integration as **VoiceOS → Quorum integration (MCP server) → Quorum capture/integration layer**, not as Quorum calling VoiceOS.
2. VoiceOS delivers only two kinds of context: agent-supplied selected text and user-attached files. Treat selected text as untrusted, possibly paraphrased or truncated, and label it as agent-supplied.
3. Cursor position, screen, and editor-document context need a separate Quorum-owned adapter (for example a VS Code extension or a macOS Accessibility helper) if the product requires them. This is a scoping decision, not part of the VoiceOS route.
4. VoiceOS already ships a Claude Code integration and its own coding-agent orchestration. Quorum's tool descriptions and intents must route on an explicit "Quorum" mention so they don't collide with it.
5. Hooks and attachment references are undocumented. Gate them on `clientInfo.version` and degrade gracefully when they are absent.
6. With Context awareness on, VoiceOS itself sends selected text and screen context to its backend. Quorum cannot change this; user-facing docs should say so.

## Method and limits

- Inspected: `Info.plist`, helper binary names, the 8 bundled integration manifests and their minified server bundles, the Integration Studio scaffold, and the host's main-process bundle inside `app.asar`. The main process is obfuscated. Its string table was decoded offline into a scratch copy that is not committed; only the string-array literal was evaluated.
- Read local VoiceOS settings key names only. No database rows, transcripts, or credentials were read.
- Not covered: Windows hosts, `remote-mcp` authentication beyond preference headers, OAuth integrations, the agent's actual argument-filling behavior, and behavior differences in other VoiceOS versions.
