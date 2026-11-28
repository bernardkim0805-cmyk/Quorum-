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
