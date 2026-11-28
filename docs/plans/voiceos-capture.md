# VoiceOS API and MCP capture plan

Status: proposed; no provider capabilities have been verified. "VoiceOS" must be resolved to the exact product, documentation, API version, and MCP server before choosing SDKs or tool names.

## Goal and ownership

Let a voice command capture approved cursor/editor context or selected files and attach that context to an orchestration request. Use the VoiceOS API for the capabilities it actually provides and its MCP server for verified tools. This plan does not assume that transcription, cursor location, editor selection, filesystem access, or screenshots are available through either interface.

Keep transcription adapters beside `VoiceOSConnection`. Introduce a separate capture boundary for cursor and file context; `CameraInputConnection` represents camera frames and does not describe editor/file capture. The integration layer maps finalized voice input and approved capture references into the external algorithm's request boundary.

## Discovery decisions

- Identify whether "cursor" means pointer position, selected text/caret in an editor, or the Cursor editor application. Begin with a user-triggered selection/file capture; defer continuous recording.
- Record the exact API authentication, endpoints, rate limits, and MCP transport/tool descriptions in ignored `.local/voiceos/` files.
- Determine which source supplies active document, selection range, cursor coordinates, file bytes, MIME type, and timestamps. If unavailable from VoiceOS/MCP, plan an editor/OS adapter explicitly.
- Confirm microphone, editor, accessibility, screen capture, and filesystem permissions only for the chosen capabilities.
- Agree how capture references reach orchestration: `UserRequest` currently has text and source, but no attachment field. Do not silently put file contents in `text` or change shared exports without coordination.

## Proposed data boundary (to agree, not implemented)

| Record | Proposed fields |
|---|---|
| Capture request | request ID, requested source, explicit scope, allowed workspace roots |
| Capture context | capture ID, timestamp, source application, source kind, optional pointer coordinates or selection range |
| File reference | opaque local ID, MIME type, byte count, optional content hash; private local path resolved by capture adapter |
| Capture result | context, approved references, availability/error state, cancellation state |

Preserve the distinction between metadata and actual content. Raw paths, selected text, audio, file contents, and screenshots stay in `.local/data/captures/` if persistence is explicitly enabled. Storage is off by default in the environment template.

## Milestones

1. **Capability map:** document confirmed API/MCP operations locally and choose the initial cursor meaning and target platform.
2. **Contract proposal:** specify start/capture/cancel/dispose behavior, event subscription cleanup, result/error types, and request attachment handling. Coordinate shared changes.
3. **Adapters:** implement VoiceOS API and MCP adapters using private connection configuration; select the required editor/OS bridge if needed.
4. **Capture flow:** final voice command → explicit capture scope → approved context → request integration. Handle missing selection, inaccessible files, cancellation, and expired credentials.
5. **Integration verification:** use a temporary workspace and a deliberately selected file; verify that only the selected context reaches the consuming boundary.

## Future acceptance checks

- No capture occurs on startup; a finalized command or explicit user action initiates it.
- File access resolves symlinks and enforces allowed roots and byte limits; excluded secret files and files outside scope are rejected.
- Permission denial, empty selection, binary content, disconnected MCP, timeout, and cancellation produce actionable errors.
- Duplicate partial transcripts do not trigger repeated capture; disconnect/unsubscribe releases resources.
- Logs exclude file contents, tokens, and private provider details; saved content follows an explicit retention/deletion policy.
- No orchestration or work division logic is implemented by this package.
