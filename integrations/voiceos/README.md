# Quorum for VoiceOS

This folder is a local MCP integration. VoiceOS calls Quorum; Quorum does not call a VoiceOS API. No VoiceOS API key is needed. The desktop app keeps its own model connections private.

## Install

Use Quorum 0.1.2 or newer. Choose **Help → Connect VoiceOS** to find the ready-to-install folder. In VoiceOS, choose **Settings → Agent Mode → Integrations → Install from folder**, select that folder, and enable Quorum. Reload after updates.

The packaged folder contains a bundled `server.cjs` and its manifest. VoiceOS supplies Bun to run it; no npm install is needed by the person installing it.

## Try it

- “Open Quorum.”
- “Create a project called Biology in Quorum.”
- “Tell Quorum, in Biology, to explain cell division using ten percent quality and ninety percent efficiency.”
- “What is Quorum doing in Biology?”
- “Stop the Biology task in Quorum.”

Confirm the VoiceOS action card. Sending instructions starts planning, which may consume your connected provider's tokens. Review and approve the plan inside Quorum before execution. VoiceOS cannot approve execution through this bridge.

Open-project commands match the projects currently open in Quorum by exact name or ID. Project tabs are currently session-local; completed outputs and receipts remain in Quorum's private application data. Follow-ups carry a bounded, explicitly labeled excerpt of the previous request/result. This is not unlimited conversation memory.

Selected text is accepted only when explicitly included, labeled agent-supplied. Automatic screen/cursor capture, attached-file reading, camera context, and subscription CLI execution remain separate integrations. The bridge cannot read arbitrary files or run arbitrary commands.

## Local boundary

The integration uses a mode-0600 Unix socket and a per-launch token in the owner's mode-0700 Quorum application-data folder. It never receives model API keys. Status tools return project names/status rather than complete deliverables. Requests are bounded and command IDs deduplicate effects. Timeouts report unknown outcomes and never automatically resubmit tasks.

The manifest requests no network, transcript-hook, camera, or microphone permissions. VoiceOS itself handles speech and its own account/model usage. Quorum's connected agents still require their own supported API or local-model configuration.

## Develop and verify

```sh
npm ci
npm run build
npm test
```

Build output is `desktop/.stage/voiceos-integration/` in the repository. Tests perform the MCP handshake, tool discovery, tool calls, argument validation, and authenticated socket dispatch with synthetic responses. They make no paid model calls. Native app testing and VoiceOS installation are separate verification steps.

The implementation follows the official [VoiceOS integration contract](https://docs.voiceos.com/integrations/build-with-code) and [MCP stdio server documentation](https://ts.sdk.modelcontextprotocol.io/server).

## URL-based connection in VoiceOS 0.1.43

The installed app's current interface is **Apps → Custom → Create**. Its composer accepts an MCP server URL. Run `node integrations/voiceos/http-server.mjs` from the repository to start the local Streamable HTTP adapter; paste the URL it prints into that composer and choose Generate. The actual URL includes a private per-install route stored outside Git in Quorum's private application data. No model API key is used by the URL adapter. Keep this local server running during the demo.

`createQuorumServer` registers the same bounded tools for either stdio or HTTP. Python parallel: a factory returning a configured service. Racket parallel: a function returning handlers in a hash. The HTTP callback accepts only the loopback host, its private route, same-origin or native-client requests, and bounded JSON POST bodies, then delegates to the MCP SDK. Python parallel: validate a request before dispatching; Racket parallel: `cond` followed by handler invocation. Startup prints the local endpoint only after binding succeeds. This adapter was started for the demo; further testing remains stopped at the user's request.

## Repairing a generated “Local App” stub

The Studio may generate a generic app around a pasted localhost URL instead of registering the MCP server itself. A generated `Local App` with `get_status`, `query_data`, and `execute_action` is not the Quorum integration. Quorum exposes `quorum_open_project`, `quorum_submit_task`, `quorum_list_projects`, `quorum_task_status`, and `quorum_cancel_task`.

For the observed generated stub, quit VoiceOS and run `node scripts/repair-voiceos-connection.mjs` from the repository, then reopen VoiceOS. The repair refuses other apps, backs up the selected integration records privately, preserves the generated runtime/launchers and registration identity, installs the bundled Quorum implementation, and updates that integration's cached name/manifest. It preserves other app and account configuration. The already-repaired integration intentionally does not match the stub precondition again.

The repair's validation block selects only the known generated integration and its scoped folder before writing. Python parallel: filter records, validate the path, then raise on mismatch; Racket parallel: `filter` followed by `unless` checks. Its backup block copies only the selected records/source into private application data. Python parallel: `mkdir(mode=0o700)` and private JSON writes; Racket parallel: create a restricted directory and write the selected records. The replacement block keeps the original ID and runtime while substituting the real tools and compiled server. Python parallel: a dictionary copy with selected overrides; Racket parallel: `hash-set`. The final block atomically replaces the settings file, preserving all unrelated fields. Python parallel: `os.replace`; Racket parallel: rename a completed temporary file.
