# Quorum Contracts MVP

A UI-free contract repository for independently building the Quorum agent orchestration system.

This repository contains typed interfaces only. It does not run an application and does not include implementations, mocks, or UI code.

## Features

| Feature | Contract | Owner branch |
|---|---|---|
| VoiceOS input | `src/features/voice/contracts.ts` | `feature/voiceos` |
| Camera input | `src/features/camera/contracts.ts` | `feature/camera-input` |
| Orchestration algorithm | `src/features/algorithm/contracts.ts` | `feature/orchestration-algorithm` |
| Learning backend | `src/features/learning/contracts.ts` | `feature/ml-learning-backend` |
| Agent connections | `src/features/agents/contracts.ts` | `feature/connected-agents` |
| UI integration | `src/features/ui/contracts.ts` | `feature/ui` |

## Shared types

Shared request, preference, agent, work-item, and plan types live in `src/types.ts`.

## Integration preparation

Bernard's [workspace plans](docs/plans/README.md) cover VoiceOS API/MCP cursor and file capture, user supplied API wrappers, and an ML efficiency checker that consumes the separately owned orchestration algorithm. These are plans and environment templates only.

Use `.env.example` as a template for ignored `.env.local`. Keep all actual API configuration and credentials in `.env.local` or `.local/`; `config/connections.example.json` contains disabled placeholders only.

## Team workflow

1. Clone the repository and branch from `main` using the owner branch name in the table.
2. Add your implementation beside the contract in your feature folder.
3. Preserve existing exported names and shared types unless coordinated.
4. Keep implementation dependencies inside the feature branch.
5. Open a pull request for integration review.

Contributors with write access can push their feature branches to this repository. Other contributors can fork this public repository, push branches to their forks, and open pull requests against `main`. The branch names in the table are suggestions; each branch name must be unique within its repository. This scaffold does not provide user accounts, isolated data, or a running application.

## Download source

Use **Code → Download ZIP** on GitHub, or run `npm run download`.

## Validate contracts

```bash
npm install
npm run check
```
