# Feature Integration Boundaries

Each feature owns a `contracts.ts` file and an independent README.

## Branches

- `feature/voiceos`
- `feature/camera-input`
- `feature/orchestration-algorithm`
- `feature/ml-learning-backend`
- `feature/connected-agents`
- `feature/ui`

## Rules

- Do not import implementation packages from another feature.
- Depend on `../../types.ts` shared types only.
- Preserve exported names unless a coordinated merge changes them.
- Add implementations beside contracts in the feature folder.
- Keep UI code outside this contract-only MVP.
