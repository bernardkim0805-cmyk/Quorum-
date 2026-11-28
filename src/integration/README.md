# Integration host

The end-to-end path lives here, on `main`:

```
request source ──▶ planner ──▶ work session ──▶ agent dispatch ──▶ agents
 (VoiceOS, UI)                   (prompts,          (registered              │
       ▲                          guardrails)        connections)            ▼
 control source                                                       view (UI) + observers
 (gestures, voice)                                                     (learning, telemetry)
```

`createQuorumHost` in `host.ts` runs one request through every stage. Each stage is an injected seam defined in `contracts.ts`. `main` ships a stand-in for each seam (`fallback.ts`), so the whole path runs today, and each feature branch plugs in by replacing one stand-in.

## Try it

```bash
npm run quorum -- "your request"          # real answer from the local Ollama model (free, offline)
npm run quorum -- "your request" --mock   # no model; canned output
npm test
```

Local model settings: `QUORUM_LOCAL_MODEL_URL` (default `http://127.0.0.1:11434`, loopback only) and `QUORUM_LOCAL_MODEL` (default `llama3.2`). The local model stays as Quorum's free mode after the other branches merge.

## Which branch fills which seam

| Seam (`contracts.ts`) | Stand-in on `main` | Replaced by | Notes |
|---|---|---|---|
| `RequestSource` | CLI (`scripts/quorum.mjs`) | **bernard/claude**: VoiceOS bridge. **feature/ui**: `createUIRequestSource()` in `src/features/ui/integration.ts` | Already wraps `createUIIntegration({ onRequest })` as a `RequestSource` (tested in `test/ui-integration.test.ts`). VoiceOS selection and attachments go in `Submission.context`. |
| `ControlSource` | none | **Camera-branch**: control gestures (open palm → `cancel`) | Gestures never answer quizzes or unlock work. |
| `planner` (`OrchestrationAlgorithm`) | `createSingleStepPlanner` | The orchestration algorithm. Interim: `createAssignmentPlanner` from **justin/student-guardrails** | Unchanged shared contract. |
| `sessions` (`SessionFactory`) | `createSequentialSession` | **justin/student-guardrails**: `createWorkSession` | See the adapter below. |
| `dispatch` (`Dispatch`) | `createLocalModelDispatch` | **bernard/claude**: connection adapters per registered agent (CLI, API key, local model) | Same message shape as Justin's `DispatchMessage`. |
| `view` (`HostView`) | console view in the CLI | **feature/ui**: the React app's view (`src/features/ui/web/components/QuorumApp.tsx`) | Implements `renderItemStatus` and `renderResults` and shows every `ItemStatus` (failed, waiting, locked, in review…). `renderRequest` is idempotent, since the host re-renders UI-submitted requests. |
| `observers` (`HostObserver`) | none | **bernard/codex**: learning and telemetry | Attempt-ID alignment is still to be agreed. |

### Justin's work session as the `sessions` seam

```ts
import { createWorkSession } from '../features/environment/session.ts'

const sessions: SessionFactory = (plan, context, dispatch) =>
  createWorkSession(plan, policiesFor(plan), context, dispatch, {
    mode: policiesFor(plan).size ? 'assignment' : 'workspace',
    approveContext: approvedFields, // from the user's confirmation
    reviewOutput: reviewer,         // the real output reviewer
  })
```

`createWorkSession` already returns `{ run, cancel }` with results shaped like `ItemResult`, and takes the same `RequestContext` fields (`transcript`, `selection`, `files`). `answerQuiz` stays available to the UI.

## Rules every seam keeps

- **Never rejects:** `submit` returns a `failed` run with a short, safe message. Planner and provider error details are not shown to the user.
- **Cancellation:** `host.cancel(requestId)` or a `cancel` control aborts the active agent call and cancels remaining items.
- **No retries:** a failed item leaves its dependents `waiting`.
- **Usage:** provider-reported token counts, or `null` when unknown. Never 0 as a stand-in.
- **Shared context once:** the brief (instruction, selection, file index) is a byte-identical prefix in every agent message, so providers can cache it. File excerpts are not sent by the stand-in.
- **Observers can't break a run:** their exceptions are ignored.

## Merging the feature branches into `main`

`main` already adopted the identical edits other branches make to shared files: Justin's `types.ts` fields (`dependsOn`, `tradeoff`) and `rewriteRelativeImportExtensions`, and the UI's `exclude` for `src/features/ui/web`. Those lines merge without conflicts.

A trial merge of all four branches in this order (2026-11-28) needed only these configuration fixes; after each step `npm run check` passed and every test passed (46 TypeScript tests at the end), and both `npm run demo` and `npm run quorum` ran:

| Order | Branch | Conflicts | Resolution |
|---|---|---|---|
| 1 | justin/student-guardrails | `package.json` | Keep all scripts (`test`, `quorum`, `demo`) |
| 2 | bernard/claude | `package.json`, `.env.example`, `.gitignore` | Keep all scripts; union of env and ignore entries |
| 3 | feature/ui | none | |
| 4 | bernard/codex | `package.json`, `README.md` | Keep the longest `download` exclusion list; combine README sections |

The trial also type-checked Justin's `createWorkSession` and `createAssignmentPlanner`, and the UI's `createUIIntegration`, against these seams without changes. Codex's Python tests (`services/learning`) need their own Python 3.14 environment and were not part of the trial.
