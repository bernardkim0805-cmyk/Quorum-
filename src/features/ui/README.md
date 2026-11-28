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

## Plugging into the integration host (main)

```ts
import { createQuorumHost } from '../../integration/host.ts'
import { createUIRequestSource } from './integration.ts'

const { integration, source } = createUIRequestSource()
const host = createQuorumHost({ planner, agents, sessions, dispatch, view: uiView })
host.connect({ requests: [source] })
await integration.mount(uiView)
```

- The request bar sends `preferences.tradeoff` (quality % / token-efficiency %) alongside the preset, and the UI shows each preset's exact weights.
- The view implements the optional `renderItemStatus` and `renderResults`, so live item states (failed, waiting, locked, guidance-only, blocked, withheld, cancelled) show on the agent marbles and in their panels.
- `test/ui-integration.test.ts` runs the UI source through the real host with main's stand-ins.
- The web app still runs on its own mock orchestrator (`web/lib/mock.ts`) until a host runs alongside it in the browser or behind an API.
