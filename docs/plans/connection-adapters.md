# Connection adapter runtime plan

Status: proposal. This complements [API connections](api-connections.md), which covers the private configuration files, the schema, and validation. This plan covers what happens after a connection is configured: authentication, permissions, invocation, cancellation, error normalization, and the execution telemetry adapters emit. Proposed types are in [`src/proposals/connections.ts`](../../src/proposals/connections.ts). Nothing is implemented.

## Scope and layering

```
OrchestrationAlgorithm (external) ─▶ executor / integration layer ─▶ ConnectionHandle.invoke()
                                                                       │
                       SecretResolver (.env.local) ◀── ConnectionAdapter (http | mcp-stdio | mcp-http)
                                                                       │
                                                          AttemptTelemetrySink (boundary to the evaluator)
```

- An adapter turns validated private configuration into a `ConnectionHandle`. A handle exposes only the operations or tools the user allowed.
- Agent bridging (exposing a connection as an `AgentContract` and executing a `WorkItem`) sits above this layer and is optional per connection.
- VoiceOS is **not** a connection. It is an inbound MCP client handled by the [capture plan](voiceos-capture.md).

## Agent registration and mode selection

Quorum must work for people without paid plans. When someone registers an agent, Quorum picks the **access mode** for them:

| Mode | What it uses | Cost to the user |
|---|---|---|
| `cli-subscription` | An installed agent CLI (for example `claude`, `codex`) signed in with a paid plan | Included in the subscription, within its usage limits |
| `cli-free` | An installed CLI on a provider's free tier, where the provider offers one | Free, with tight limits |
| `api-key` | The provider's API with the user's own key in `.env.local` | Pay per token |
| `local-model` | A model running on the user's computer (for example through Ollama) | Free; quality depends on the model and hardware |

Registration flow:

1. **Pick the agent:** Claude, ChatGPT/Codex, Gemini, local model, or another API or MCP server.
2. **Detect what's available:** is the CLI installed and signed in, is an API key set, is a local model server running. Detection reads status only. It never sends a task and never spends credits.
3. **Ask only what detection can't answer:** "What plan do you have for this agent? Free / Paid subscription / I'll use an API key / Not sure." For "Not sure", Quorum offers one tiny test request, with the user's approval, and picks the mode from the result.
4. **Choose the mode:** a signed-in paid CLI → `cli-subscription`; an API key → `api-key`; Free → `cli-free` if the provider offers it, otherwise recommend `local-model`.
5. **Confirm:** show the chosen mode, what it costs, and its limits. The user can switch it before saving.
5a. **Name and logo (optional):** the user can name the agent and upload its logo. A rejected logo doesn't block registration. See the [agent logos README](agent-logos-README.md).
6. **Save** the mode and the non-secret settings in `.local/connections.json`. Credentials stay in `.env.local`, or with the CLI's own sign-in.

Runtime rules:

- **Never switch to a paid mode without consent.** If a subscription or free limit runs out, Quorum stops that agent and offers the alternatives (wait, local model, API key). It never moves to `api-key` silently.
- An optional spending cap applies to `api-key` mode.
- If sign-in expires or the plan changes, the next failed call marks the agent as needing re-registration instead of retrying.
- Detection commands, CLI flags, plan names, and whether free tiers include CLI use change over time. Each provider's adapter documents what it checks, and these are verified before implementation.
- API keys use Quorum-specific names (`QUORUM_ANTHROPIC_API_KEY`, `QUORUM_OPENAI_API_KEY`). A CLI that finds its standard variable (for example `ANTHROPIC_API_KEY`) may bill the API instead of the subscription, so subscription-mode CLI processes must never receive provider key variables.

**Implemented** in `src/features/agents/` (run `npm test`):

- [`registration.ts`](../../src/features/agents/registration.ts): selection rules, the registration flow, and runtime fallback options.
- [`node-probes.ts`](../../src/features/agents/node-probes.ts): real read-only checks. A CLI counts as installed if it's an executable on `PATH`. Sign-in uses `claude auth status` and `codex login status` (exit 0 = signed in, 1 = signed out, anything else or a timeout = unknown). These commands come from third-party references and must be re-verified once the CLIs are installed. Child processes receive only an allowlisted environment, so no API keys. The local model check is `GET /api/version`, accepted only on loopback addresses.
- [`agent-store.ts`](../../src/features/agents/agent-store.ts): saves registrations to `.local/agents.json` (`QUORUM_AGENTS_FILE`) using atomic, owner-only writes. It refuses to overwrite a damaged file. This is kept separate from `.local/connections.json`, whose format belongs to the connection configuration work.

Still to build: the user-facing prompts (`RegistrationIO`) and the test request for each provider. Both belong with the UI or CLI layer.

## Authentication

| Type | Behavior |
|---|---|
| `none` | No credential. The host allowlist still applies. |
| `bearer` | `Authorization: Bearer <secret>` from `credentialEnv` |
| `header` | A named header from `credentialEnv`. Reserved and hop-by-hop header names are rejected. |
| `query` | Discouraged, because it leaks into logs and proxies. Allowed only with an explicit config flag; the parameter is redacted everywhere. |
| `oauth2` | Later: a separate token-lifecycle adapter (PKCE, refresh, revocation) with tokens kept under `.local/` |
| MCP stdio | Credentials passed to the child process only through an explicit env allowlist. The child never inherits the full Quorum environment. |
| MCP HTTP | Bearer or header auth as above. MCP OAuth only after the server's documented flow is verified. |

`SecretResolver` resolves only names referenced by the connection's config. A missing secret fails before any network or process activity. There is no fallback to repository defaults or to another connection's secret. Secrets never appear in descriptors, errors, telemetry, or debug output.

## Permissions (deny by default)

- **Operations:** HTTP connections invoke only operations declared in config, each with a fixed method and path template. MCP connections invoke only tools in `allowedTools`. Tool descriptions and schemas from MCP servers are untrusted input and never widen permissions.
- **Writes:** non-GET/HEAD operations and MCP tools not marked read-only require `allowWrites: true` on the connection. An optional per-call confirmation hook gives the caller the final say.
- **Destinations:** requests go only to the configured origin. Redirects are followed only within the allowed hosts, and credentials are stripped on any cross-origin hop. Hosted deployments additionally need SSRF controls (private IP ranges, DNS rebinding); local config alone does not supply them.
- **stdio trust:** the first use of a command records an explicit trust decision with a hash of the command, its arguments, and the executable's contents in `.local/`. Any change requires trusting it again.
- **Registration is passive:** loading, validating, or listing a connection never invokes an operation.

## Invocation, timeouts, and retries

- `invoke(request, signal)` takes an `AbortSignal`, an opaque `invocationId`, the caller's correlation IDs (`requestId`, `runId`, and optional `workItemId`), and an optional `idempotencyKey`.
- Limits per connection: connect timeout, total timeout, stream idle timeout, maximum response bytes (bodies are read incrementally and aborted at the cap), and concurrency.
- **Adapters never retry on their own.** `main`'s README requires one retry owner, and that's the routing engine. An adapter makes exactly one outbound try per `invoke` and reports whether a retry would be safe (`retryable`, `retryAfterMs`). The engine decides whether to call again; each call is a new attempt with its own attempt ID.
- If the outcome is unknown (the connection dropped or the call timed out after a write was sent), the result is `failed` with category `unknown_outcome` and the call is never retried automatically.

## Cancellation

| Situation | Behavior |
|---|---|
| Signal aborted before send | No request; `cancelled`, no attempt recorded as sent |
| HTTP in flight | Abort the fetch, release the body; `cancelled`, or `unknown_outcome` for non-idempotent writes |
| MCP in flight | Send `notifications/cancelled` for the request ID, stop waiting, ignore any late result |
| `close()` on stdio | Close stdin, wait a grace period, then SIGTERM followed by SIGKILL; reject pending calls as `cancelled` |

## Error normalization

Every failure becomes an `AdapterError { category, retryable, httpStatus?, retryAfterMs?, message }`. The `message` is a fixed template plus safe identifiers. Provider bodies, URLs, headers, and arguments are excluded. Raw details go only to opt-in local debug logs under `.local/data/` with redaction.

| Source | Category | Retryable |
|---|---|---|
| Invalid or unknown config, unsupported auth | `config_invalid` | no |
| Missing secret | `credential_missing` | no |
| Operation or tool not allowed, writes disabled, host not allowed | `not_allowed` | no |
| HTTP 401 | `auth_failed` | no |
| HTTP 403 | `permission_denied` | no |
| HTTP 408, 504, client timeout | `timeout` | only if idempotent |
| HTTP 429 | `rate_limited` | only if idempotent (after `Retry-After`) |
| HTTP 4xx (other) | `provider_error` | no |
| HTTP 5xx | `provider_error` | only if idempotent |
| DNS, connect, TLS, reset before send | `network` | only if idempotent |
| Invalid JSON or schema mismatch | `invalid_response` | no |
| Response over the cap | `response_too_large` | no |
| MCP JSON-RPC error, or a tool result with `isError` | `provider_error` | no |
| MCP server exited or disconnected | `network` (or `unknown_outcome` if a write was in flight) | only if idempotent |
| Aborted | `cancelled` (terminal status, not a failure) | no |
| Write sent, outcome unknown | `unknown_outcome` | never |

## Execution telemetry boundary (proposal for Codex)

This follows the committed [efficiency checker plan](efficiency-checker.md): per-work-item execution records with IDs, start and end times, actual usage when available, retries, and failure or cancellation state. Missing usage is unknown, never zero. Adapters emit; they never import evaluator internals.

| Field | Meaning |
|---|---|
| `attemptId` | Unique per outbound try. The caller (the engine, through the work session) allocates it; a retry by the engine is a new call with a new ID. |
| `attemptNumber` | 1-based within (`runId`, `workItemId`) |
| `requestId`, `runId`, `workItemId?` | Correlation IDs passed in by the caller. `runId` is allocated by the integration host before planning. The adapter never invents them. |
| `connectionId`, `operation` | Opaque user-assigned IDs. Hash them before export if they could be identifying. |
| `startedAt`, `elapsedMs` | Wall-clock start for ordering; elapsed time from a monotonic clock in the adapter process |
| `status` | `succeeded` / `failed` / `cancelled` |
| `failureCategory` | The category from the table above, or null |
| `usage` | `{ inputTokens, outputTokens }`, each a number or null, plus `provenance: 'provider-reported' \| 'unavailable'`. Each adapter documents which provider fields it maps. |
| `httpStatus?`, `retryable` | Redacted error detail. No message text. |

Rules: emitting must not block or throw into the call path. The sink tolerates duplicate and out-of-order delivery by `attemptId`. A call cancelled before it was sent emits no attempt.

## Milestones

1. **A1 — contract agreement:** review these types with Codex (telemetry fields, failure categories, how check results map to learner signals) and with the orchestration owner (an executor context with a signal and correlation IDs, since `AgentExecutor.execute` has neither).
2. **A2 — resolution:** a `SecretResolver` over `.env.local` and validation built on the agreed `api-connections.md` schema. Both fail closed.
3. **A3 — HTTP adapter:** declared operations, auth types, limits, redirects, cancellation, error mapping (no retries: the engine owns them). Test against a synthetic local server.
4. **A4 — MCP client adapter:** stdio (trust record, env allowlist, shutdown) and Streamable HTTP. Tool allowlisting and cancellation. Test against a synthetic MCP server.
5. **A5 — executor bridge and telemetry:** map work items to invocations and emit attempt events to the agreed sink.
6. **A6 — hardening:** redirect and SSRF tests, oversized and slow responses, process crashes, a redaction canary sweep.

## Acceptance checks

- A missing secret, unknown kind, disallowed operation or tool, or write without `allowWrites` fails before any outbound request or process start.
- A cross-origin redirect never carries the credential. A redirect to a host outside the allowlist fails as `not_allowed`.
- Cancelling mid-request finishes within a bounded time, sends MCP `notifications/cancelled`, and never reports success.
- A non-idempotent call that times out after sending reports `unknown_outcome` and is not retried.
- An adapter makes exactly one outbound try per call. When the engine retries, the two calls produce two attempt events with distinct IDs; usage from both is reported when available, and null usage stays null.
- 401, 403, 429, 5xx, invalid JSON, oversized responses, and server crashes map to the documented categories.
- Canary secrets, URLs, headers, and bodies never appear in errors, telemetry, or default logs.
- Two connections with different credentials in one process share no auth state.
