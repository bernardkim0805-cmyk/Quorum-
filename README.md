# Quorum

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

**Separate constraints:** token budget, monetary budget, deadline, parallelism, and a user-selected minimum quality are separate from the weights. Any mandatory engine quality bars must be reconciled with how the preference behaviour is advertised.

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

The host supports an injected plan approver. The development CLI executes immediately. A production host must supply the approval handler and continue to enforce action-specific authorization at dispatch.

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
| CLI, single-step planner, guarded session, local-model dispatch | Available development path on this branch. Main provides the host and its stand-ins. | `npm run quorum` |
| Agent registration and directory (modes, names, logos) | Feature-branch implementation | `bernard/claude` |
| Routing engine | Feature-branch implementation; connection and ML handoffs need validation | Sharvesh's engine |
| Work sessions and learning policies | Guarded session factory for the integration host. Learning demo runs with a local quiz fixture. | `justin/student-guardrails` |
| Web UI | Feature-branch implementation; the full inventory above remains planned | `feature/ui` |
| Python efficiency learner | Offline/shadow implementation | `bernard/codex` |
| Complete VoiceOS and camera experience | Planned integration | VoiceOS plans on `bernard/claude`; camera on the `Camera` branches |
| Shared editor, external documents, export, durable history | Planned | — |

## Development

### Workflow

```bash
npm ci
npm run check
npm test
npm run quorum -- "Explain Quorum" --mock
npm run demo
```

The `--mock` command makes no model calls. Without `--mock`, `npm run quorum` sends the request to a local Ollama model (`QUORUM_LOCAL_MODEL_URL`, default `http://127.0.0.1:11434`, loopback only; `QUORUM_LOCAL_MODEL`, default `llama3.2`).

| Script | What it does |
|---|---|
| `npm run check` | Type-checks the contracts and integration code |
| `npm run build` | Emits type declarations to `dist/` |
| `npm test` | Runs the tests in `test/` with Node's built-in test runner |
| `npm run quorum -- "request"` | Runs one request end to end through the integration host |
| `npm run demo` | Runs the local Learning mode quiz and review demo |
| `npm run download` | Packages the source as a ZIP |

### Repository layout

| Path | Contents |
|---|---|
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
