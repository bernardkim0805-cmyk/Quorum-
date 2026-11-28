# UI Feature

This repository reserves the UI integration boundary only. No UI implementation or framework is included.

## Contract

Implement `UIIntegration` and consume `UIOrchestrationView` from `contracts.ts`.

## Responsibilities

- Mount independently selected UI technology.
- Present requests and orchestration plans.
- Forward submitted input as a `UserRequest`.
- Render feature errors and loading states.

UI dependencies belong in the feature branch implementation, not this contract-only MVP.
