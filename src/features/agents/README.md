# Connected Agents Feature

Owns agent discovery, connection management, and execution adapters.

## Contracts

Implement `AgentRegistry` and `AgentExecutor` from `contracts.ts`.

## Responsibilities

- Register and list connected agents.
- Connect or disconnect agents.
- Execute a `WorkItem` through the appropriate provider.
- Return provider-independent outputs.

Do not couple this feature to a specific orchestration UI.

## Agent registration

`registration.ts` chooses how a newly registered agent is reached and paid for: `cli-subscription`, `cli-free`, `api-key`, or `local-model`. It detects what it can (CLI installed and signed in, API key set, local model reachable), asks the user only for the plan, runs a test request only with approval, and never switches to a paid mode without consent. Real read-only probes are in `node-probes.ts`, and saved registrations go to `.local/agents.json` through `agent-store.ts`. Prompts are injected by the UI or CLI layer. See [connection adapters](../../../docs/plans/connection-adapters.md#agent-registration-and-mode-selection).

## Names and logos

At registration the user can give an agent a display name and upload its logo (`logo.ts`: validated PNG, JPEG, WebP, or safe SVG, 256 KB maximum, stored content-addressed under `.local/agents/logos/`). `agent-directory.ts` gives the UI each agent's name and logo, keyed by hash for caching. See the [agent logos README](../../../docs/plans/agent-logos-README.md).
