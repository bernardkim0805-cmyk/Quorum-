# Quorum: worker handoff

Quorum routes multi-step work across AI models using user-selected cost, quality, and speed preferences. Sharvesh owns the routing algorithm. This branch, **`bernard/codex`**, contains the shared TypeScript contracts, Python learning components, synthetic fixtures, and integration plans.

The Python learner runs locally. The complete orchestration application is not assembled on this branch, and the router is represented here by its contracts and saved design reference.

## Start here

| What you need | Read |
|---|---|
| Existing routing algorithm and learning hooks | [Sharvesh routing reference](docs/reference/routing-engine-sharvesh.md) |
| Compatibility with the implemented `engine/` code | [Engine/ML alignment review](docs/reviews/engine-ml-alignment.md) |
| Python environment, EMA learner, and feedback protocol | [Learning README](services/learning/README.md) |
| Scikit-learn training, predictions, and limitations | [Scikit-learn guide](services/learning/SCIKIT.md) |
| Deliberately bad placeholder and measured synthetic comparison | [Worst-case experiment](services/learning/WORST_CASE.md) |
| Exact proposed telemetry names, IDs, and failure categories | [Telemetry contract](docs/plans/efficiency-telemetry.md) |
| Response to Claude's adapter questions | [Claude handoff](docs/plans/claude-telemetry-handoff.md) |
| Work-type coverage and storage estimates | [120-family dataset catalog](docs/plans/dataset-catalog.md) |
| Algorithm-specific boundary cases | [Routing dataset coverage](docs/plans/routing-dataset-coverage.md) |
| Function explanations with Python/Racket parallels | [Implementation walkthrough](services/learning/WALKTHROUGH.md) |

The saved router explanation is supplied project context, not verified implementation or current model/pricing metadata. Its verbatim original is stored privately in the author's ignored local files; the checked-in reference preserves the architecture and open decisions for other workers.

## What works on this branch

| Component | Current behavior |
|---|---|
| TypeScript contracts | Shared request, preference, agent, work-item, plan, and six feature interfaces; type check and declaration build |
| Immediate quality learning | Model/version/step-type EMA: `new = 0.8 * old + 0.2 * observed`; explicit priors, persistent SQLite state, replay protection, and JSON-lines commands |
| Task-specific quality prediction | Random-forest classifier predicts a supplied checker's PASS/FAIL outcome from pre-dispatch metadata |
| Usage and cost prediction | Random-forest regressor predicts input/output tokens; supplied model-specific rates convert them to estimated single-attempt USD cost |
| Offline evaluation | Task-group train/test split, prior/mean baselines, Brier loss, accuracy, token MAE, and measurement-coverage counts |
| Local model artifacts | Versioned manifests, feature-support checks, file hashes, and fallback directives for unsupported inputs |
| Synthetic fixtures | Preference rankings, execution/accounting cases, and a 120-family work taxonomy |

All predictor outputs remain **advisory** with `routingEligible: false`. Synthetic models return `smoke_only`; models trained on real records return `offline_candidate`. The smoke generator creates 144 invented records across 24 task groups. It verifies the software path, not real routing quality, cost savings, or full taxonomy coverage.

## Get this branch and install

```bash
# New clone:
git clone --branch bernard/codex https://github.com/bernardkim0805-cmyk/Quorum-.git
cd Quorum-

# Check your runtimes:
node --version
python3 --version

# TypeScript tooling:
npm ci

# Python tooling:
python3 -m venv .venv
.venv/bin/python -m pip install -r services/learning/requirements.lock
.venv/bin/python -m pip install --no-deps -e services/learning
```

The frozen Python environment was verified with **Python 3.14.3** on macOS ARM64. Use Python 3.14 to reproduce this environment. Package source declares Python 3.11+, but the frozen lock includes dependencies requiring newer Python versions; do not expect this lock to install unchanged on Python 3.11. An older-runtime dependency set needs separate resolution and verification.

The learning CLIs need no provider account, API key, or downloaded VoiceOS app for synthetic/local tests. Run the following commands from the repository root so relative private-data paths resolve consistently. The CLIs do not automatically load `.env.local`.

## Verify the branch

```bash
npm run check
npm run build
.venv/bin/python -m pip check
.venv/bin/python -m unittest discover -s services/learning/tests -v
```

The current Python suite contains **26 tests** covering persistence, duplicate/conflicting feedback, concurrent writers, validation, model-version isolation, grouped splitting, missing data, fallback, artifact integrity, pricing, CLI workflows, and the deliberately wasteful router experiment.

There is no npm `test` script on this branch yet. Claude added one with Node types on `bernard/claude`; integrate it together with his tests and dependency changes.

## Run the learning examples

### Immediate quality update

```bash
.venv/bin/python -m quorum_learning \
  --db .local/data/learning/synthetic-demo.sqlite3 \
  < services/learning/examples/feedback.jsonl
```

This seeds a fake research score at 4, applies one supplied FAIL, and reads 3.6. Replaying the event does not apply the failure twice. Operational errors are journaled without lowering content-quality scores. Whole-run judge scores are not automatically assigned to individual steps.

### Train and query the scikit-learn smoke model

```bash
.venv/bin/python -m quorum_learning.predictor_cli demo \
  --data .local/data/learning/synthetic-executions.jsonl

.venv/bin/python -m quorum_learning.predictor_cli train \
  --data .local/data/learning/synthetic-executions.jsonl \
  --artifacts .local/data/learning/scikit-demo-v1 \
  --allow-synthetic

.venv/bin/python -m quorum_learning.predictor_cli predict \
  --artifacts .local/data/learning/scikit-demo-v1 \
  < services/learning/examples/prediction.json
```

Use fresh dataset/artifact paths if they already exist: these commands refuse to overwrite them. Rates in the example are invented. Synthetic training requires explicit opt-in; mixing real and synthetic records is rejected. A saved artifact uses trusted Python serialization: load only locally produced or otherwise trusted artifacts.

## Integration boundary for other workers

- **Router ownership:** consume Sharvesh's splitter, quality bars, weighted model selection, dependency waves, cascade, and receipt. Learning code does not implement a replacement router.
- **Feedback:** the existing router supplies checks and assessments. The EMA bridge accepts `seed`, `get`, `observe`, and `snapshot`; see the learning README for exact fields. PASS probability is not a calibrated confidence or a validated 1–5 quality rating.
- **Correlation:** the orchestration/integration layer allocates `runId` before planning; the caller allocates `invocationId`; each actual outbound attempt receives a new `attemptId`. Adapters pass these IDs through rather than inventing run ownership.
- **Training records:** capture features at model-selection time and attach actual usage and supplied verdicts afterward. Keep all related projects/tasks, candidate executions, and weight variants in the same `taskGroupId` before train/test splitting. Existing EMA-only logs cannot reconstruct missing features.
- **Failure semantics:** preserve `unknown_outcome` for writes that may have happened without confirmation. Do not retry them automatically or treat them as confirmed failed mutations. See the telemetry handoff for dispatch/effect state and reconciliation.
- **User objective:** token efficiency means reducing monetary token cost at model-specific input/output rates. A two-slider 90% efficiency / 10% quality setting maps to cost weight 0.9, quality weight 0.1, speed weight 0. Raw token totals remain diagnostic. The router owns weighting and quality bars.

The generic proposed telemetry protocol and Sharvesh's `onStepDone` callback still need an adapter. The current `LearningBackend` interface is not implemented by the Python sidecar, and shared request types still expose named presets rather than arbitrary numeric weights. Preserve existing exports until coordinated.

## Ownership and branch coordination

| Worker | Branch / responsibility |
|---|---|
| Codex / Bernard | `bernard/codex`: Python learning, evaluation, datasets, telemetry proposal |
| Claude | `bernard/claude`: VoiceOS/capture, API adapters, and agent integration work |
| Sharvesh | Routing engine and work division; coordinate changes with its owner |

Use separate checkouts/worktrees. See [worktree guidance](docs/plans/worktrees.md); its absolute paths describe the original machine, so use your own local paths on other computers.

Before editing, inspect `pwd` and `git status --short --branch`. Keep changes scoped and coordinate shared contracts, `package.json`, `package-lock.json`, and `tsconfig.json`. In a combined merge, preserve **both** our extended `download` script and Claude's npm `test` script, `@types/node`, lockfile additions, and `"types": ["node"]`. Claude's branch has not been merged into this one.

Contributors with write access can push feature branches and open pull requests. Other contributors can fork this public repository and submit pull requests from their forks. The baseline contract folders remain:

| Area | Contract |
|---|---|
| Shared types | `src/types.ts` |
| Voice | `src/features/voice/contracts.ts` |
| Camera | `src/features/camera/contracts.ts` |
| Algorithm | `src/features/algorithm/contracts.ts` |
| Learning | `src/features/learning/contracts.ts` |
| Agents | `src/features/agents/contracts.ts` |
| UI | `src/features/ui/contracts.ts` |

## Private configuration and data

Use `.env.example` for a new ignored `.env.local` without overwriting existing settings. Put actual endpoints, credentials, imported provider specs, connection metadata, captures, execution logs, snapshots, datasets, and learned artifacts in `.env.local` or `.local/`. `config/connections.example.json` is a disabled synthetic design template.

`.gitignore` excludes local environments, `.local/`, data/artifact directories, Python caches, SQLite files, and generated ZIPs. These rules prevent ordinary staging; they do not encrypt data or remove previously committed content. Local IDs and learned artifacts can be private even when they contain no API keys. Never force-add private files.

## Remaining work

1. Connect structured router callbacks and executor/adapter telemetry to the learner and execution-record schema.
2. Collect representative real labeled runs, with appropriate local consent and retention rules. The 120-family catalog is a coverage plan, not 120 populated datasets or a guarantee of exhaustive coverage.
3. Resolve user-configurable versus mandatory quality bars, assessment attribution, and price/usage mapping, including cached/hidden token billing where relevant.
4. Evaluate held-out project/time slices, probability calibration, and preference-sensitive routing utility against the existing router/EMA behavior.
5. Define explicit model/score-table activation, rollback, and repair-comparison protocols before applying learned predictions to live routing.

## Source archive

Run `npm run download` to generate an ignored `quorum-contracts.zip` containing contracts, Python source/tests, safe templates, and reference/planning documents. The script excludes local environments, private data, and generated state. GitHub's **Code → Download ZIP** also works; select `bernard/codex` first to download this branch's contents.
