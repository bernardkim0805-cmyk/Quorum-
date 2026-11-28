# Contract proposals

Draft types that type-check with the scaffold but are **not agreed**. Feature code must not import them. Existing exports in `src/types.ts` and `src/features/*/contracts.ts` are unchanged.

| File | Plan | Needs agreement from |
|---|---|---|
| `capture.ts` | [VoiceOS capture](../../docs/plans/voiceos-capture.md) | Orchestration owner (decision D2: how attachments reach `UserRequest`) |
| `connections.ts` | [Connection adapters](../../docs/plans/connection-adapters.md) | Codex (telemetry fields, config shape) and the orchestration owner (executor signal and correlation IDs) |

Once agreed, move each type into its feature folder and delete it here.
