# Orchestration Algorithm Feature

Owns task decomposition and work assignment.

## Contract

Implement `OrchestrationAlgorithm` from `contracts.ts`.

## Responsibilities

- Translate `UserRequest` plus connected agents into an `OrchestrationPlan`.
- Respect preference, token budget, and parallel-agent limits.
- When `preferences.tradeoff` is present, use its quality and token-efficiency percentages to weigh model choice and estimated token cost. Apply the token budget and parallel-agent limit independently. For requests without a tradeoff, use the existing preference preset.
- Select or rank agents by capability.
- Provide the rationale for the generated plan.

Do not connect directly to VoiceOS, cameras, UI, or storage.
