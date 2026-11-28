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

## Implementation (feature/ui)

- `integration.ts`: framework-free `UIIntegration` (`createUIIntegration`). Root `npm run check` covers it.
- `web/`: Next.js + Tailwind + react-three-fiber galaxy front page. The centre orb is the request, and each orbiting orb is an agent with its work items.
- `web/lib/mock.ts`: sample agents plus a mock orchestrator that feeds `renderPlan` until the real agents and algorithm features land. Swap `startMockOrchestrator` in `web/components/QuorumApp.tsx` for the real call.

Run it:

```bash
cd src/features/ui/web && npm install && npm run dev
```

The root `tsconfig.json` excludes `src/features/ui/web`, because the app has its own tsconfig and dependencies.
