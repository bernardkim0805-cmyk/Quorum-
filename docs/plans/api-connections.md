# User supplied API connection plan

Status: configuration design only. `config/connections.example.json` is an illustrative disabled template; there is no loader, schema validator, HTTP wrapper, or MCP client yet.

## Goal and boundary

Let a user register their own providers without hardcoding provider URLs or credentials into source. Initial scope is configurable HTTP/JSON APIs and MCP servers. "Any API" means an extensible adapter interface: GraphQL, streaming, SDK-specific authentication, binary protocols, and other special cases may require dedicated adapters. Do not promise universal compatibility from a URL and key alone.

Keep the generic connection layer separate from agent execution. A later adapter may expose a connection as an `AgentContract` and execute a `WorkItem` through `AgentExecutor`; not every API is an agent. The external algorithm decides assignment and work division.

## Private configuration design

- `.env.local`: credentials and any private endpoint environment values. Proposed `CUSTOM_API_BASE_URL` in the JSON example must be added locally when that connection is configured.
- `.local/connections.json`: user supplied IDs, URLs or URL environment references, authentication references, request mappings, operation definitions, allowed MCP tools, and limits.
- `.local/specs/`: imported OpenAPI documents and provider tool catalogs, including public APIs entered by this user.
- `.local/data/`: private debug output with redaction and explicit retention; credentials never appear in output.

Tracked examples contain synthetic labels and environment variable names only. No credentials are embedded in example JSON. A future loader must fail closed if a required credential is missing and must never fall back to a repository default credential.

## Configuration and adapter proposal

| Area | Planned behavior |
|---|---|
| Registration | Stable ID, kind, enabled flag, capability description, operation mappings; validate before connecting |
| HTTP auth | None, bearer, header/query API key; OAuth requires a separate token lifecycle adapter |
| Request mapping | Explicit method/path, input schema, headers, body/query mapping, output normalization |
| HTTP execution | Timeout, cancellation, rate limits, bounded responses, normalized errors |
| Retry policy | Default zero; permit bounded retries only for operations known to be safe or with an idempotency key |
| MCP remote | Verify transport and authentication from server documentation; explicit tool allowlist |
| MCP stdio | Private executable/argument configuration; explicit trust decision before executing supplied commands |
| Extensibility | Register additional adapters for unsupported protocols/auth without changing orchestration |
| Observability | Record connection/operation IDs and metrics; redact request/response bodies, URLs, and credentials by default |

## Milestones

1. **Schema:** choose a runtime validator and define a versioned schema, env reference resolution, errors, and configuration precedence. Validate disabled examples without executing them.
2. **HTTP adapter:** explicit operation mapping and none/bearer/API-key authentication; test with synthetic local endpoints.
3. **MCP adapter:** select a compatible SDK after verifying VoiceOS MCP; implement capability discovery and restricted tool execution.
4. **Import:** optionally read a local OpenAPI document, preview operations, and require explicit selection before use. Importing a spec must not execute requests.
5. **Agent bridge:** normalize supported outputs through `AgentExecutor`, emit agreed evaluation telemetry, and document supported/unsupported provider capabilities.

## Future acceptance checks

- Two separate local configurations use distinct provider credentials without shared global state.
- Unknown kinds, missing environment values, malformed requests, and unsupported auth fail before an outbound request.
- User explicitly controls HTTP methods/operations and MCP tools that can execute; registering a connection performs no write operation.
- Credential-bearing redirects and URLs are handled without leaking authentication to another origin.
- Timeouts, cancellation, 401/403/429 responses, invalid JSON, and oversized responses produce bounded failures.
- A hosted backend must validate destinations against SSRF and isolate users' secrets; local configuration alone does not supply that deployment boundary.
- Git staging and distributed source archives exclude all actual provider configuration and credentials.
