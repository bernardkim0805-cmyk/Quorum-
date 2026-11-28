# Bernard's integration workspace

Status: plans and environment templates, plus implemented agent registration in `src/features/agents/` (access-mode detection and selection, names and logos, the agent directory). No VoiceOS capture, provider calls, MCP execution, evaluation, or model training is implemented here. The product overview and rules live in `main`'s README; these plans follow it. `bernard/work` is the shared planning baseline; [separate worktrees](worktrees.md) support Codex and Claude work.

## Work packages

| Package | Plan | Proposed implementation location |
|---|---|---|
| VoiceOS API + MCP cursor/file capture | [Capture](voiceos-capture.md) | `src/features/voice/` adapters and a future `src/features/capture/` boundary |
| User supplied API wrappers | [API connections](api-connections.md) | Future `src/features/connections/`; agent bridges in `src/features/agents/` |
| ML efficiency checker | [Efficiency](efficiency-checker.md) | `src/features/learning/` evaluation modules |

The orchestration algorithm and work division are owned by another contributor. Consume `OrchestrationAlgorithm.createPlan`, `UserRequest`, `OrchestrationPlan`, and `WorkItem` as existing boundaries. Any additional telemetry contract must be agreed with that contributor before implementation. No shared TypeScript exports change in this preparation.

## Local environment

1. Run `npm ci` for the existing TypeScript contract tools.
2. Copy `.env.example` to `.env.local` if it does not already exist.
3. Create `.local/connections.json` with `{ "schemaVersion": 1, "connections": [] }` if absent.
4. Add real credentials to `.env.local`. Keep all user supplied API configuration, endpoints, MCP commands, OpenAPI documents, and tool metadata under `.local/`. `config/connections.example.json` is a disabled design example, not a working loader or validated schema.
5. Run `npm run check` and `npm run build` to validate the current contract scaffold.

The setup for this branch creates an empty ignored local environment and connections file. Other clones must perform steps 2–3. Do not overwrite an existing local configuration when repeating setup.

`.env.local`, `.local/`, local variants such as `connections.local.json`, `data/`, and `artifacts/` are ignored. Tracked examples must stay synthetic. Ignoring files prevents ordinary Git staging; it does not encrypt files or remove anything already committed. Future logs and errors must redact credentials and private provider metadata before leaving local storage.

No dotenv loader, Python environment, ML library, SDK, or MCP runtime has been installed. Select dependencies after the discovery milestones in each plan. Local settings are per checkout; a hosted multi-user secret store and account isolation would require a separate design.

## Integration order

1. Confirm the VoiceOS product/API/MCP capabilities and agree on capture events and execution telemetry.
2. Specify and validate the private connection configuration, then build adapters behind the agreed boundary.
3. Build explicit cursor/file capture and forward approved context into the orchestration integration layer.
4. Record execution metrics from the external algorithm/executor, establish baselines, then evaluate an offline ML checker.

## Completion criteria for this preparation

- Environment example contains no real credentials or endpoints.
- Actual local configuration is ignored by Git.
- Each work package has scope, decisions, milestones, and future acceptance checks.
- Existing contract check and declaration build still pass.
