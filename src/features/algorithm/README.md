# Orchestration Algorithm Feature

Owns task decomposition and work assignment.

## Contract

Implement `OrchestrationAlgorithm` from `contracts.ts`.

## Responsibilities

- Translate `UserRequest` plus connected agents into an `OrchestrationPlan`.
- Respect preference, token budget, and parallel-agent limits.
- Select or rank agents by capability.
- Provide the rationale for the generated plan.

Do not connect directly to VoiceOS, cameras, UI, or storage.
