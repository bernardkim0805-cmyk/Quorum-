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
| `RequestSource` | CLI (`scripts/quorum.mjs`) | **bernard/claude**: VoiceOS bridge. **feature/ui**: `createUIIntegration({ onRequest })` | Set `request.source` to `voice` and pass `quality_percent` or `preference` in `Submission.toolSettings`. Put approved selection and attachments in `Submission.context`. |
| `ControlSource` | none | **Camera-branch**: control gestures (open palm → `cancel`) | Gestures never answer quizzes or unlock work. |
| `planner` (`OrchestrationAlgorithm`) | `createSingleStepPlanner` | The orchestration algorithm. Interim: `createAssignmentPlanner` from **justin/student-guardrails** | Unchanged shared contract. |
| `sessions` (`SessionFactory`) | `createSequentialSession` | **justin/student-guardrails**: `createWorkSession` | See the adapter below. |
| `dispatch` (`Dispatch`) | `createLocalModelDispatch` | **bernard/claude**: connection adapters per registered agent (CLI, API key, local model) | Same message shape as Justin's `DispatchMessage`. |
| `view` (`HostView`) | console view in the CLI | **feature/ui**: the React app's `UIOrchestrationView` | `renderItemStatus` and `renderResults` are optional extras for live progress. |
| `observers` (`HostObserver`) | none | **bernard/codex**: learning and telemetry | Attempt-ID alignment is still to be agreed. |

### Justin's work session as the `sessions` seam

Use `createGuardedSessionFactory` from [`work-session.ts`](work-session.ts) as the host's `sessions` option. The host still calls the injected planner. The development CLI uses the factory with the single-step placeholder planner and local or mock dispatch.

- Select `workspace` or `assignment` from trusted project configuration. Supply a policy per work item in assignment mode.
- Set `briefDisclosure` for transcript or selection text shared with all session recipients. Supply `approveContext` for per-item disclosure and `reviewOutput` for artifact and summary release.
- Production hosts supply `approvePlan` before dispatch. The host passes it a defensive copy of the proposal and an abort signal. Returning false or cancelling finishes the run without dispatching.
- In Learning mode, wire `requestQuizAnswer` to the authenticated UI. The host supplies the prompt and answer choices, and the session verifies the returned option. The host can return locked results when the hook is absent. The session stores quiz attempts in memory.
- Dispatch uses the connected-agent snapshot and the plan's assignment. The production connection adapter must still verify that each agent can act on the requested target at dispatch.

## Rules every seam keeps

- **Never rejects:** `submit` returns a `failed` run with a short, safe message. Planner and provider error details are not shown to the user.
- **Cancellation:** `host.cancel(requestId)` or a `cancel` control aborts the active agent call and cancels remaining items.
- **No retries:** a failed item leaves its dependents `waiting`.
- **Usage:** provider-reported token counts, or `null` when unknown. Never 0 as a stand-in.
- **Shared context once:** the brief (approved instruction, approved selection, file index) is a byte-identical prefix in every agent message. The guarded session can send approved per-item excerpts.
- **Observers can't break a run:** their exceptions are ignored.
- **Run IDs:** the host allocates a `runId` before planning (`renderRun`, `runStarted`), so a repeated request gets a new run. It's passed to `itemFinished` and returned on `HostRun`. Attempt IDs come from the session for each actual try.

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
