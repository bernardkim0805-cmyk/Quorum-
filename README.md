<p align="center">
  <img src="docs/assets/quorum-logo.svg" width="160" alt="Quorum logo: three white dots on a dark rounded square">
</p>

# Quorum

**Desktop build (0.1.4):** opens the original marble workspace. The optional **Agent chats · demo** button shows the four-chat presentation; press **Run demo** there. Sample replies and completion are labeled simulated. Install the included Quorum folder in VoiceOS to send spoken instructions into this UI. See [demo instructions](desktop/DEMO.md) and [VoiceOS setup](integrations/voiceos/README.md).

**Desktop beta:** [download the Apple Silicon Mac installer](https://github.com/bernardkim0805-cmyk/Quorum-/releases/tag/desktop-v0.1.1-beta). A self-contained app can also be built with `npm run desktop:setup` and `npm run desktop:package`. It supports real typed API/local-model workspace runs, plan approval, progress, and Markdown output. See [install/build instructions](desktop/README.md) and the [desktop function walkthrough](desktop/WALKTHROUGH.md). VoiceOS, camera UI, assessed Learning mode, full document editing/export, and live ML activation are not enabled in this beta.


Quorum coordinates several AI agents on one piece of work. You describe what you want, by voice or text, and set how much to favour efficiency or quality. Quorum's routing engine splits the work into steps and assigns each one to a connected agent. After you approve the plan, the agents work on one shared deliverable through reviewed changes, and you open, export, or keep working on the result.

This repository holds the shared contracts, the integration host that connects the parts, and per-feature work on separate branches.

## Contents

- [How a request flows](#how-a-request-flows)
- [Team ownership](#team-ownership)
- [Feature inventory](#feature-inventory)
- [1. The headmaster](#1-the-headmaster)
- [2. Efficiency preferences](#2-efficiency-preferences)
- [3. User-connected agents and APIs](#3-user-connected-agents-and-apis)
- [4. Plan approval](#4-plan-approval)
- [5. Live camera, cursor, and files](#5-live-camera-cursor-and-files)
- [6. The shared workspace](#6-the-shared-workspace)
- [7. Live tree and node states](#7-live-tree-and-node-states)
- [8. Questions, failures, and recovery](#8-questions-failures-and-recovery)
- [9. Learning mode](#9-learning-mode)
- [10. Results and export](#10-results-and-export)
- [11. Efficiency measurement and learning](#11-efficiency-measurement-and-learning)
- [12. Data and event handoff](#12-data-and-event-handoff)
- [13. Privacy](#13-privacy)
- [14. Current implementation status](#14-current-implementation-status)
- [15. Sharvesh's algorithm and integration handoff](#15-sharveshs-algorithm-and-integration-handoff)
- [Development](#development)
- [Contributing](#contributing)

## How a request flows

```
Voice / text / approved context
              ↓
Headmaster interprets the request
              ↓
Quorum validates settings and available connections
              ↓
Algorithm proposes steps, assignments, dependencies, and estimates
              ↓
User approves the work
              ↓
Connected agents execute through supported adapters
              ↓
Reviewed changes update the shared workspace
              ↓
Verified result → open, export, or continue
              ↓
Usage and supplied assessments → efficiency learning
```

## Team ownership

| Owner | Scope | Main handoff |
|---|---|---|
| **Sharvesh** | Routing engine: splitting tasks, selecting eligible agents, dependencies, parallel waves, retries, checks and upgrades, estimates, and receipts | Accept connected-agent candidates and adapters; provide plans, selection reasons, and attributed execution observations |
| **Bernard** | VoiceOS/MCP integration, cursor and file capture, agent registration and connections, agent directory and logos, integration host, headmaster settings, events, questions and errors, workspace storage, and export backend | Connect the engine, work sessions, camera signals, UI, and ML observer |
| **Justin** | Environment prompts, approved context, work sessions, output review, permissions and session policy, learning locks, and quiz gates | Supply policy decisions and reviewed results; coordinate pauses, questions, cancellation, and learning states |
| **Kenneth** | Project and settings UI, request composer, plan approval, agent tree, workspace editor, review panels, permissions and questions, results and export controls, efficiency views, deployment, and integration merges | Render actual backend states and connect controls to their owning services |
| **Mars** | Camera access, live local gesture and activity detection, confidence and debouncing, camera lifecycle, and requested still frames | Emit camera events and approved frames; Quorum decides when and where to request semantic analysis |
| **Codex** | Efficiency telemetry, dataset specifications, evaluation, quality-score learning, scikit-learn predictors, shadow testing, and improvement proposals | Consume usage and agent-provided assessments; return evaluated, versioned learning candidates |

## Feature inventory

| Area | Required features | Backend owner |
|---|---|---|
| Projects | Create and open a project, settings, run history, destination, headmaster selection | Bernard |
| Agent connections | Add, test, and disconnect; name and logo; availability; capabilities; access mode; limits | Bernard |
| Custom APIs | Private endpoint and authentication configuration, operation definitions, input/output mapping, validation, connection test | Bernard |
| Request composer | Voice and text, problem description, selected text, approved attachments, context preview | Bernard + Justin |
| Efficiency settings | Exact weights, visible preset mappings, optional budgets, parallelism, speed preference | Sharvesh + Bernard |
| Camera | Permission, on/off, active indicator, local detection status, uncertainty, requested-frame analysis | Mars + Bernard |
| Plan approval | Steps, assigned agents, dependencies, reasons, estimates, destination and format, permissions, approve or cancel | Sharvesh + Bernard + Justin |
| Live agent graph | Dependency edges, names and logos, status, progress summaries, node details | Bernard + Sharvesh |
| Document workspace | Outline, editable sections, sources, comments, proposed and accepted changes | Bernard + Justin |
| Research workspace | Sources, notes, summaries, citations | Bernard |
| Code workspace | File tree, diffs, test and build results, scoped repository actions | Bernard + Justin |
| Concurrent editing | Conflict warning, preserve user edits, interrupt and stale state, restart or replan | Bernard + Justin |
| Change review | Accept or reject, attribution, base version, conflict handling, supported undo | Justin + Bernard |
| Permissions | Exact action and target, diff, approve or deny, affected work | Bernard + Justin |
| Questions | Group related questions, collect answers, resume affected work | Bernard + Justin |
| Learning mode | Guidance, quizzes, feedback, locked and unlocked states | Justin |
| Failures | Safe explanations, blocked dependencies, reconnect, retry, or switch options | Bernard + Justin + Sharvesh |
| Results and export | Open or continue, preview, format and destination, validation, overwrite review | Bernard |
| Efficiency report | Estimates versus actual usage, cost, latency, overhead, quality evidence, missing data | Codex + Sharvesh |
| Learning status | Shadow and offline status, dataset coverage, evaluation, fallback, snapshot version | Codex |
| Privacy and history | Authorized context, connection revocation, persistence and retention settings | Bernard |

Kenneth owns the UI for every area; the third column names the backend owner.

## 1. The headmaster

The headmaster is the conversational entry point. It interprets the request, proposes settings, relays plans and questions, and reports results. Quorum itself performs the orchestration.

**VoiceOS is the intended default voice entry point:**

```
VoiceOS MCP client → Quorum MCP server → host → connected-agent adapters
```

- **Other headmasters:** another connected agent can act as headmaster only when its adapter supports the required conversational and tool capabilities. Registration alone is not enough.
- **Selection:** the headmaster is chosen per project and changed in project settings.
- **Typed requests** can work without an AI headmaster.
- **Screen access** depends on the entry point and its implemented capture adapter. Don't assume that an app's internal screen understanding exposes screenshots, cursor coordinates, or document contents to Quorum.

### Proposed request fields

These need agreement with the existing contracts before implementation.

| Field | Meaning |
|---|---|
| `instruction` | The requested work |
| `problem_description` | The headmaster's interpretation of the problem; agent-supplied, not verified capture |
| `selected_text` | The selection, with provenance: `agent-supplied` or `adapter-read` |
| `attachments` | Approved, scoped file references |
| `preferences` | Validated numeric weights and optional constraints |
| `destination` | Quorum's workspace or an authorized external target |
| `outputFormat` | The requested supported export format |

Users should be able to preview the context that will be used. Missing or uncertain context should produce a question rather than a guess.

## 2. Efficiency preferences

Users choose how much weight to give efficiency versus quality.

**"90% efficiency / 10% quality" expresses preference weights.** It doesn't guarantee 90% savings or prescribe a particular answer-quality score.

The agreed engine objective computes monetary cost from token usage and each model's input and output rates. Keep both token counts and cost:

- Fewer tokens and lower cost are not interchangeable across differently priced agents.
- Subscription and local connections may have no meaningful per-call dollar charge.
- Distinguish actual charges, list-price estimates, and unavailable measurements.
- Display the exact numeric mapping for presets such as "cheap" or "balanced".
- A two-weight setting gives speed zero weight; expose speed separately if it's supported.

**Separate constraints:** token budget, monetary budget, deadline, parallelism, and a user-selected minimum quality are separate from the weights. Sharvesh's algorithm also applies its own quality eligibility bars before weighted selection. A high efficiency weight does not remove those bars. The UI must show that behavior and report when no candidate meets the bar; this README does not change the algorithm to make a weight setting promise a different result.

**Record** the objective and the pricing/baseline version used for each run.

## 3. User-connected agents and APIs

Users connect agents in three supported ways:

- Authenticated CLI agents.
- Local models.
- Private API configuration.

**Routing considers only connected, available agents** with the right capabilities and authorization. This applies to planning, execution, retries, checking, comparisons, and judging. There is no hidden fallback to an unconnected provider.

- A static model catalog can supply initial metadata; it doesn't make a usable connection.
- An AI subscription doesn't automatically provide API access.

### Custom API support (planned)

Users can supply an API specification and a private connection configuration. A working integration requires:

- supported authentication;
- defined operations and their allowed effects;
- input/output mapping;
- response validation;
- scope enforcement;
- connection testing and safe failure handling.

Pasting an arbitrary endpoint doesn't automatically create a working adapter.

Credentials, endpoints, private schemas, and request bodies stay local and private. Only sanitized examples belong in Git.

## 4. Plan approval

Before executing the proposed work, show:

- steps, assignments, and dependencies;
- selection reasons and unmet constraints;
- estimated tokens and cost, where available;
- planning usage already incurred;
- output destination and format;
- requested permissions.

**Approval** can come from the UI or by voice. Gesture approval requires a verified camera control adapter and an active approval context.

**Local-only bypass:** skipping approval for local-only runs may be an explicit project option. It must never bypass authorization for writes or other consequential actions.

**Current development CLI:** `npm run quorum` executes immediately; the approval gate isn't implemented there yet.

## 5. Live camera, cursor, and files

### Camera detection

While the user has the camera on, supported detection runs locally:

- gestures and hand landmarks;
- presence;
- basic activity signals derived from tested detectors and rules.

Hand tracking alone doesn't understand arbitrary activity.

**Detailed understanding happens separately:** Quorum requests a small number of approved still frames, initially 1–2, and sends them to a connected vision-capable agent. This is live local detection plus on-demand image analysis, not continuous video reasoning.

### Camera rules

- Off by default, with a permission prompt and a visible active indicator.
- Detection stops when the camera is switched off.
- No video is uploaded for local detection.
- No frames or video are saved by default.
- External frame analysis requires explicit user action and an authorized destination.
- Confidence and uncertainty are always visible.
- No identity, emotion, or sensitive-trait inference.
- Camera activity never grades students, judges attention, answers quizzes, or unlocks assessed work.
- Timeline buffers or contact sheets need a separately agreed capture and retention policy.

### Cursor and file context

- Cursor coordinates, screen snapshots, selections, and attachments each require a supported capture path.
- Preserve provenance and use scoped references.
- MCP image transport alone doesn't establish that VoiceOS's model can interpret those images; verify that capability before depending on it.

## 6. The shared workspace

Agents contribute to one coordinated deliverable through reviewed changes.

| Workspace | Main UI | Planned outputs |
|---|---|---|
| Document | Outline, sections, comments, sources | PDF, Word, Markdown, plain text |
| Research | Sources, notes, summaries, citations | PDF, Markdown, plain text |
| Code | File tree, diffs, test and build results | Project folder and supported repository actions |

### Where the work happens

| Destination | What happens |
|---|---|
| An existing document or folder | Reviewed changes are applied through an authorized connector. The existing document is the result. |
| A new requested format | Agents draft editable content, which is then rendered through the export service. |
| No destination specified | The result stays in the workspace, with supported exports offered. |

Google Docs is a **proposed** connector, not a shipped capability. The connector's actual access scopes determine what access is promised.

### Concurrent editing

Sections and files have assigned owners. Every proposed change needs an ID, an author, a target, and a base version.

When the user edits a section an agent is working on:

1. Warn that the current work may be interrupted.
2. Preserve the user's edit.
3. Request cancellation and reject stale changes.
4. Offer to restart or replan from the new version.
5. Show updated usage estimates.

- Unrelated edits don't need to interrupt other agents.
- Cancellation doesn't prove that an external write was rolled back.
- Keep accepted-change history, and offer undo where the target supports it.

### Coding tools

- Access is per project and limited to authorized folders, repositories, and operations.
- Reading, building, and testing follow the configured policy.
- Actions requiring additional approval pause the affected node and its dependents.
- Credentials stay with the owning adapter.
- A signed-in CLI is not proof of sandboxing. Enforce its actual access boundaries and describe them accurately.

## 7. Live tree and node states

The UI shows one node per work item, with dependency edges between them. One agent may own several nodes. Names and logos are resolved from stable agent IDs.

| State | UI behaviour |
|---|---|
| Waiting / queued | Show the scheduling or dependency reason |
| Working | Show bounded, safe progress |
| Needs permission | Show the action, target, and diff, with approve and deny |
| Question | Collect an answer and identify the affected steps |
| Review / withheld | Show the review status and any permitted explanation |
| Locked / guidance only | Explain the applicable learning rule |
| Done | Open the accepted output |
| Failed / blocked | Explain the cause and recovery options |
| Cancelling / cancelled | Separate a requested cancellation from a confirmed stop |
| Interrupted / stale | Offer restart or replan |
| Outcome unresolved | Reconcile a possibly applied external action before retrying |

These are proposed UI states, not replacements for the existing shared enums.

**Current host behaviour:** it reports `running` at dispatch and the final statuses after the session returns. Streaming output, durable subscriptions, immediate completion events, and permission and question events need additional implementation.

## 8. Questions, failures, and recovery

Quorum coordinates all communication through the UI and the headmaster.

- Group compatible questions instead of repeatedly interrupting the user.
- Continue independent work where supported; pause dependent work.
- Show safe categories and actionable recovery options.
- Never expose credentials or raw provider error messages.
- Have one retry owner, and observe every actual attempt.
- Never automatically retry a write whose outcome is unknown.
- Paid fallback requires prior explicit authorization or fresh approval.
- Missing usage stays unknown, never zero.
- A completed session doesn't mean every work item succeeded.

## 9. Learning mode

Justin owns the learning rules, review, quizzes, and locks.

- The UI must distinguish guidance, assessed work, review, and unlocked content.
- Agents must not bypass the learning gate by putting restricted output in another section, file, or progress message.
- Camera signals may offer help; they can never determine assessment outcomes.

## 10. Results and export

- Record the requested format and destination in the approved plan.
- Document agents mainly produce editable structured text or Markdown; supported renderers create the PDF and Word files.
- Before reporting success, validate:
  - correct format and non-empty, readable output;
  - expected content and requested constraints;
  - a successful write to the authorized destination.
- Show unsupported formats explicitly and offer alternatives.
- Review overwrite and conflict changes.
- Don't promise identical rendering or external rollback without implementation support.
- Large artifacts stay in scoped storage; headmasters relay summaries and authorized references.

## 11. Efficiency measurement and learning

Agents assess answer quality. Codex consumes those assessments to evaluate efficiency.

**The first Python implementation includes:**

- immediate EMA quality-score updates;
- offline scikit-learn predictions for supplied checker outcomes;
- input/output-token predictions;
- grouped evaluation that separates related task and project examples;
- synthetic fixtures and wasteful-router experiments.

These don't establish real-world savings or prove that a repair worked.

### Intended feedback loop

1. Record request-time preferences and pre-dispatch features.
2. Observe every attempt within a declared usage scope.
3. Attach execution outcomes, nullable usage, latency, and attributed assessments.
4. Identify evidence-supported inefficiency hypotheses.
5. Compare candidate changes against baselines and held-out real data.
6. Use paired experiments to test repairs.
7. Publish evaluated, versioned candidates with fallback and rollback information.

### Rules

- Predictions remain advisory until the router integration gate is satisfied.
- Unknown verdicts don't become PASS.
- Transport failures don't automatically reduce content quality.
- PASS probabilities are not interchangeable with 1–5 quality ratings.
- Fractional learned scores require an agreed checking policy.

### Learning implementation and worker resources

The Python learner is now on `main` in `services/learning/`. Its EMA updater stores versioned scores locally; the offline scikit-learn classifier predicts supplied checker outcomes and the regressor predicts input/output tokens. Every predictor artifact remains advisory with `routingEligible: false`; merging does not activate learned routing.

| Resource | Use |
|---|---|
| [Learning README](services/learning/README.md) | Private SQLite state, explicit priors, feedback commands, deduplication, and setup |
| [Scikit-learn guide](services/learning/SCIKIT.md) | Grouped evaluation, metrics, coverage gates, training/prediction, and limitations |
| [Worst-case experiment](services/learning/WORST_CASE.md) | Synthetic wasteful-router test with deduplication and price-only controls; no claims of real-world savings |
| [Function walkthrough](services/learning/WALKTHROUGH.md) | Python/Racket explanations of functions and tests |
| [Dataset catalog](docs/plans/dataset-catalog.md) | 120 work families and coverage dimensions; a specification, not populated or universally exhaustive datasets |
| [Routing coverage supplement](docs/plans/routing-dataset-coverage.md) | Engine-specific score, cascade, usage, and objective cases |
| [Telemetry proposal](docs/plans/efficiency-telemetry.md) | Proposed event names, identity, usage, effect-state, and reconciliation semantics |
| [Claude telemetry handoff](docs/plans/claude-telemetry-handoff.md) | Adapter field names and ownership decisions |
| [Saved routing explanation](docs/reference/routing-engine-sharvesh.md) | Historical source and its differences from the current engine |
| [Historical engine audit](docs/reviews/engine-ml-alignment.md) | Pinned pre-fix review; consult current engine docs for resolved findings |

The engine's `createLearningObserver(writeCommand)` supplies attributed observe commands. The host must seed model/version/step keys, connect private Python transport, and account for incomplete delivery. The broader proposed telemetry protocol is not automatically identical to engine events or the offline predictor schema. Do not feed `StepReport` directly into training or substitute probabilities for quality ratings.

Real data collection, output-cap/task-family mapping, representative held-out evaluation, fractional-score policy, and activation/rollback gates remain work for the owners above. The Python service performs no provider calls and does not load private API configuration.

## 12. Data and event handoff

Preserve existing contracts and frozen report fields. Coordinate additive extensions with their owners.

### Identifiers

| ID | Identifies |
|---|---|
| `requestId` | The submitted request |
| `runId` | One execution, allocated by the run owner before planning |
| `invocationId` | One logical operation |
| `attemptId` | One actual outbound try |
| `eventId` | One emitted observation |

Execution retries get new attempt IDs. Telemetry redelivery keeps the same event IDs.

### Requirements

- **UI events** need correlation, ordering or version information, mapped states, deduplication, and replay/resynchronization behaviour.
- **Workspace changes** need scoped targets, author attribution, base versions, review status, and conflict handling.
- **A node-status log is not an ML dataset.** ML additionally needs per-attempt usage coverage, roles, outcomes, timing, and assessment provenance.
- **Private persisted logs** should identify runs separately from requests. Persistence, retention, replay, and asynchronous observer delivery require explicit implementation.

## 13. Privacy

Keep credentials, private connection settings, captures, files, run data, datasets, and learned artifacts private.

- Use an approved secret store or ignored local storage.
- Verify ignore rules before storing secrets; don't assume `.env` is ignored.
- Never commit populated credentials or private API configurations.
- Branches and public repositories are not private storage.
- Telemetry contains allowlisted metadata, not prompts, file paths or contents, request bodies, or raw errors.
- Redaction alone cannot guarantee that arbitrary agent text is safe.
- Revocation prevents future access; it cannot erase data already transmitted.

## 14. Current implementation status

| Component | Status | Where |
|---|---|---|
| Shared contracts and integration host | On `main`, with stand-in components | `src/types.ts`, `src/features/*/contracts.ts`, [`src/integration/`](src/integration/README.md) |
| CLI, single-step planner, guarded session, local-model dispatch | Available development path | `main` (`npm run quorum`) |
| Agent registration and directory (modes, names, logos) | Merged into `main`; real execution adapters still need wiring | `src/features/agents/` from `bernard/claude` |
| Routing engine | Merged into `main`, including connected-agent execution, approval APIs, observations, and shadow-learning hooks; application wiring remains | [`engine/`](engine/README.md); see section 15 |
| Work sessions and learning policies | Merged into `main`; guarded host/session integration present | `src/features/environment/`, `src/integration/work-session.ts` from `justin/student-guardrails` |
| Web UI | Feature-branch implementation; the full inventory above remains planned | `feature/ui` |
| Python efficiency learner | Merged into `main`; EMA learner, offline predictors, and synthetic evaluation; live activation remains disabled | [`services/learning/`](services/learning/README.md) |
| Complete VoiceOS and camera experience | Planned integration | VoiceOS plans on `bernard/claude`; camera on the `Camera` branches |
| Shared editor, external documents, export, durable history | Planned | — |

## 15. Sharvesh's algorithm and integration handoff

**Scope:** document and integrate Sharvesh's existing algorithm. Do not redesign its scoring, quality bars, planning policy, dependency execution, retry selection, cascade, or receipt comparison to close product-integration gaps. No engine implementation is changed by this README.

The engine on `main` now includes Sharvesh's connected-agent algorithm (`cfe3d9f`) and the tested integration fixes (`f05a593`), merged on 2026-11-28. Scoring and weight types are unchanged from Sharvesh's branch. The implementation status below distinguishes library support from application wiring; merging does not automatically replace the host's planner/session adapters.

### Existing algorithm to preserve

| Stage | Sharvesh's current behavior |
|---|---|
| Step planning | Propose 1–6 steps with the types `summarize`, `research`, `write`, `code`, `plan`, and `check`; difficulty is 1–3. Validate IDs, types, dependencies, and cycles. Try the configured planner sequence, then a teaching-oriented fallback. |
| Quality eligibility | `needed = minQuality[type] + (difficulty - 2)`; add 1 when quality weight exceeds 0.6; critical steps require 5; clamp to 1–5. Base bars: summarize 3, research 4, write 4, code 4, plan 3, check 4. |
| Candidate selection | Among enabled models meeting the bar, maximize `qualityWeight * (quality / 5) + costWeight * costScore + speedWeight * (speed / 5)`. If none qualify, choose the best available, break quality ties by cost, and report `metBar: false`. |
| Cost score | Normalize estimated cost on a log scale within the eligible candidate set: cheapest scores 1, dearest 0; an equal-price pool scores 1. The implementation floors costs at `1e-12` for logarithms. This is not the older linear baseline-savings formula. |
| Estimates and savings | Estimate input tokens from characters and output tokens from the step-type table. Model-specific input/output rates produce estimated USD cost. The separate baseline model comes from the full catalog and supplies displayed savings; it does not define the log-cost selection score. |
| Dependencies and parallel work | Run ready steps in dependency waves, in groups capped by `MAX_PARALLEL`; pass bounded dependency output. Difficulty 1 uses low effort; other steps use medium. |
| Budget behavior | Check accumulated step spend before starting the next dependency wave. Already-started work and all ready groups in the current wave may exceed the threshold. Planner, comparison, and judge usage are outside that step-budget counter. Do not present it as a strict total-bill cap. |
| Execution retry | Retry an errored step once. Prefer another provider; within that pool choose the cheapest model at least as good, or the best remaining model if none is as good. Same-provider alternatives are considered when no other-provider candidate exists. |
| Borderline cascade | A non-check step is borderline when its chosen quality exactly equals the required bar. Apply free answer rules, then a model check. A failed check can trigger one redo on the cheapest better model. Current fallback behavior can keep the original answer. |
| Receipt experiment | Compare the plan against one whole-task call to the strongest enabled model; a judge scores the answers in randomized order. Engine cost includes planner, steps, checks, and upgrades. Comparison and judge costs are separate. A cheaper single call is reported honestly. |

Sharvesh's newer picker also preserves an optional `tokens` weight with learned relative token factors. It defaults to zero and is separate from monetary cost; do not silently map the UI's efficiency percentage to both cost and tokens. Its mapping needs to be visible if enabled.

Engine presets are `cheap = { quality: 0.2, cost: 0.7, speed: 0.1 }`, `balanced = { quality: 0.4, cost: 0.4, speed: 0.2 }`, and `best = { quality: 0.8, cost: 0.1, speed: 0.1 }`. Keep their mappings visible. A user-specified 90/10 efficiency/quality setting is a custom weight vector, not the `cheap` preset.

Reviewed sources: [picker](https://github.com/bernardkim0805-cmyk/Quorum-/blob/f05a593d8eabe6a80c21cdc93b6598b1b3269359/engine/src/pickModel.ts), [runner](https://github.com/bernardkim0805-cmyk/Quorum-/blob/f05a593d8eabe6a80c21cdc93b6598b1b3269359/engine/src/runPlan.ts), [cascade](https://github.com/bernardkim0805-cmyk/Quorum-/blob/f05a593d8eabe6a80c21cdc93b6598b1b3269359/engine/src/cascade.ts), and [receipt](https://github.com/bernardkim0805-cmyk/Quorum-/blob/f05a593d8eabe6a80c21cdc93b6598b1b3269359/engine/src/receipt.ts).

### Product integration status and owners

Core engine interfaces are implemented as noted below. Remaining host/UI/service work stays with the named owners; this is not permission to redesign the algorithm.

| Area | Current source behavior | Remaining handoff / owner |
|---|---|---|
| User-connected candidates and execution | The engine uses enabled, available connected candidates and supplied CLI/local/API adapters; the built-in API wrapper remains available for explicitly configured connections. | **Bernard + Sharvesh:** wire real registered connections and dispatch-time authorization into these interfaces; registration alone does not supply execution. |
| Planner connection scope | The planner sequence considers connected, plan-capable candidates only, preferring Sharvesh's named planners when connected. | **Bernard + Sharvesh:** provide the authorized connection snapshot and read-only planning dispatch. |
| Approval before work | `prepareTask()` plans without executing work; `executeTask()` requires approval and a single-use prepared handle. High-level `runTask()` accepts an approval callback or explicit authorization. | **Bernard + Justin + Kenneth:** wire the real host approval flow; pass the host run ID and preserve session/review rules. Preview assignments are provisional until dependency context is available. |
| Comparison authorization | High-level comparisons are opt-in. The low-level receipt API retains its legacy default; coverage-aware engine and total-experiment measurements are separate. | **Bernard + Sharvesh + Kenneth:** expose experiment authorization and distinct usage scopes; configured-rate valuation is not confirmed billing. |
| Shared plan and agent identity | `toOrchestrationPlan()` maps prepared steps to shared work items with stable assigned-agent IDs; final reports also identify the producing agent/attempt. | **Bernard + Kenneth:** connect the directory, UI graph, provisional assignments, and final outcomes. |
| Cancellation, permissions, questions, and streaming | AbortSignal reaches adapters; structured queued/running/terminal events exist. Permission/question interfaces and the full live UI remain application work. | **Bernard + Justin + Kenneth:** enforce read-only/tool scopes and map controls/events into guarded sessions. Cancellation cannot establish rollback of an external write. |
| Quality evidence | Checks emit PASS/FAIL/UNKNOWN tied to the checked attempt. Legacy done/answer-retention semantics remain separate from additive final-answer quality evidence. | **Codex + Justin + Kenneth:** consume structured assessments, not the answer-retention boolean. A replacement answer is UNKNOWN until separately assessed. |
| Usage completeness and attribution | Attempt observations preserve nullable/partial usage; summaries separate estimates, reported tokens, and valuation coverage. Legacy report numeric fields retain their earlier meanings. | **Bernard + Sharvesh + Codex + Kenneth:** use complete per-call observations and declared scopes; final-answer counts alone do not measure whole-step cost. |
| ML correlation and features | Run/request/invocation/attempt/event IDs and available pre-dispatch context metadata are emitted. The Python feedback adapter requires genuine model/checker versions. | **Bernard + Codex:** supply real model/version/task-family metadata and learner transport. Requested output caps remain unknown; strict predictor-record mapping still needs agreement. |
| Learned-score loading | Versioned snapshots run in shadow mode; they do not change live choices. Fractional-score checking and validated probability-to-quality mapping remain unresolved. | **Sharvesh + Codex + Bernard:** agree activation, version coverage, and rollback before changing live routing; do not silently round scores or lower bars. |
| Observer delivery | Async delivery is bounded, failures/drops/pending work are counted, and completion performs a bounded flush. Private JSONL writes are ordered and mode 0600. | **Bernard + Codex:** wire durable delivery/retention and reconciliation. Pending or dropped observations mean incomplete telemetry. |
| Safe UI errors | Adapter/high-level execution errors use safe categories; checker uncertainty is explicit. Raw SDK calls remain a low-level interface. | **Bernard + Justin:** render safe messages and review released outputs. Do not expose raw low-level provider exceptions through the UI. |
| General tasks and learning mode | Sharvesh's teaching prompts/fallback remain intact. Justin's guarded host/session integration is on main but is not automatically invoked by the engine's independent runner. | **Justin + Bernard + Sharvesh:** wire task modes, approved context, review, and learning locks without double execution or bypassing guardrails. |
| Shared artifacts and export | Engine outputs are answers/reports, not a versioned document editor, connector, or renderer. | **Bernard + Justin + Kenneth:** supply reviewed workspace changes, conflict handling, external targets, and export services. |

### Integration acceptance checklist

- Keep the existing algorithm and frozen `StepReport` meanings; add adapters/envelopes rather than repurposing fields.
- Mock-test connected-agent dispatch, plan approval, controls, status mapping, and attempt correlation before claiming end-to-end support. No paid calls are needed for these checks.
- Record the distinction between answer retention, execution success, review approval, and assessed quality; do not reinterpret a legacy boolean as evidence the source does not provide.
- Keep experiments, engine execution, and total measured usage separate; show unknown coverage explicitly.
- Start ML in observation/shadow mode. Real data and agreed score semantics are required before live learned routing.
- The merge passed TypeScript checks, 16 engine integration regressions, and the picker/cascade/runner/receipt suites offline. Root tests and CLI smoke checks also passed. Real provider/CLI connections and remaining application handoffs still require their owners' validation.

## Development

### Workflow

```bash
npm ci
npm run check
npm test
npm run quorum -- "Explain Quorum" --mock
```

The `--mock` command makes no model calls. Without `--mock`, `npm run quorum` sends the request to a local Ollama model (`QUORUM_LOCAL_MODEL_URL`, default `http://127.0.0.1:11434`, loopback only; `QUORUM_LOCAL_MODEL`, default `llama3.2`).

| Script | What it does |
|---|---|
| `npm run check` | Type-checks the contracts and integration code |
| `npm run build` | Emits type declarations to `dist/` |
| `npm test` | Runs the tests in `test/` with Node's built-in test runner |
| `npm run quorum -- "request"` | Runs one request end to end through the integration host |
| `npm run download` | Packages the source as a ZIP |

The engine is a separate Node package. Validate it independently:

```bash
cd engine
npm ci
MOCK_AI=true RUN_REAL=false npm run test:offline
```

See [the engine README](engine/README.md) and [function walkthrough](engine/WALKTHROUGH.md) for its connection/approval/observation contracts.

The Python module has its own environment. Python 3.14 reproduces the verified lock; although the source supports 3.11+, the pinned NumPy/SciPy versions require Python 3.12+ and the lock cannot be used unchanged on 3.11.

```bash
python3.14 -m venv .venv
.venv/bin/python -m pip install -r services/learning/requirements.lock
.venv/bin/python -m pip install --no-deps -e services/learning
.venv/bin/python -m unittest discover -s services/learning/tests -v
```

The current Python suite has 26 tests, including persistence/replay protection, grouped predictor evaluation, CLI workflows, and the synthetic worst-case experiment. Databases, datasets, model artifacts, and environments stay private and untracked.

### Repository layout

| Path | Contents |
|---|---|
| `services/learning/` | Local Python learner, offline predictors, and synthetic evaluation |
| `src/features/learning/fixtures/` | Synthetic preference/accounting fixtures and work-type catalog |
| `engine/` | Sharvesh's routing engine, connected-agent interfaces, and offline regression suites |
| `src/types.ts` | Shared request, preference, agent, work-item, and plan types |
| `src/features/<feature>/contracts.ts` | Each feature's contract |
| `src/integration/` | The integration host, its seams, and the stand-ins ([README](src/integration/README.md)) |
| `scripts/quorum.mjs` | The development CLI |
| `test/` | Tests |

### Feature contracts

| Feature | Contract |
|---|---|
| VoiceOS input | `src/features/voice/contracts.ts` |
| Camera input | `src/features/camera/contracts.ts` |
| Orchestration algorithm | `src/features/algorithm/contracts.ts` |
| Learning backend | `src/features/learning/contracts.ts` |
| Agent connections | `src/features/agents/contracts.ts` |
| UI integration | `src/features/ui/contracts.ts` |

## Contributing

- Work on independent branches or worktrees, and preserve the shared contracts. Coordinate changes to exported names and shared types with their consumers.
- Keep private data untracked, and validate the interfaces you own.
- Kenneth can build the UI against labelled fixtures while backend features remain unavailable.
- Run `npm run check` and `npm test` before opening a pull request. See the [integration README](src/integration/README.md) for which branch fills which seam and the expected merge conflicts.
- Contributors with write access can push feature branches here. Independent contributors can fork the repository and open pull requests against `main`.
- Separate worktrees let Claude and Codex work independently; they don't provide runtime user isolation.

To download the source, use **Code → Download ZIP** on GitHub, or run `npm run download`.
