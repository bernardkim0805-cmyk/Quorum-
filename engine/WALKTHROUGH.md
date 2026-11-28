# Engine implementation walkthrough

The examples below are small Python/Racket parallels, not additional implementations. `pickModel.ts` and `types.ts` are byte-identical to Sharvesh's connected-agent WIP. The routing formula, bars, waves, effort, backup ranking, and cascade eligibility remain his decisions.

## Run isolation and connections

| Changed function / block | Plain-language behavior | Python parallel | Racket parallel |
|---|---|---|---|
| `runtime.currentEnvironment` | Read this asynchronous request's connections, not another concurrent request's settings. | `runtime_var.get()` | `(current-runtime)` |
| `runtime.withEnvironment` | Bind settings for the complete asynchronous call tree. | Set a `ContextVar`, run, then reset its token. | `(parameterize ([current-runtime settings]) (run))` |
| `agents.getConnectedAgents` | Copy the scoped connection list; preserve a deliberate null instead of falling through to global state. | `deepcopy(scoped.agents if scoped else legacy)` | `(if scoped (scoped-agents scoped) legacy)` |
| `agents.sourceAgents` | Use scoped agents first; use fixtures only for mock mode. | `agents if agents is not None else fixtures_if_mock()` | `(if explicit-agents explicit-agents (mock-fixtures))` |
| `agents.toCandidate` | An explicitly empty capability list remains empty. | `all_types if caps is None else list(caps)` | `(if missing? all-types caps)` |
| `agents.whyUnavailable` | Let a supplied custom API adapter establish support; built-in provider restrictions belong to its own readiness check. | `adapter.ready(candidate)` | `(adapter-ready? candidate)` |
| `adapters.currentAdapter` | Resolve a per-run adapter before legacy defaults. | `scoped_adapters.get(kind, default)` | `(hash-ref scoped kind default)` |
| `adapters.adapterReady` | Require a supported provider/key only for the built-in API adapter. Injected adapters own authentication. | `if adapter is builtin: validate_provider()` | `(when (eq? adapter builtin) (validate-provider))` |

## Prepare, approve, execute

| Changed function / block | Plain-language behavior | Python parallel | Racket parallel |
|---|---|---|---|
| `index.environmentFor` | Copy connection metadata; reject duplicate identities, invalid scores/speed, and mismatched adapters; capture adapter references. | `settings = deepcopy(input); validate(settings)` | `(define settings (copy-and-validate input))` |
| `index.prepareTask`: input/context | Validate the task/weights, create or accept the host's run identity, and enter its request scope. | `ctx = RunContext(run_id); with scope: ...` | `(parameterize ([current-runtime settings]) ...)` |
| `prepareTask`: planning/preview | Run only planning; estimate provisional assignments with the existing picker; freeze the public preview and store a private execution handle. Dependency output can change later selections. | `preview = freeze(plan); handles[preview] = state` | `(hash-set! handles preview state)` |
| `prepareTask`: cleanup | Drain available observations even if preparation fails. | `finally: await flush()` | `(dynamic-wind void work flush)` |
| `index.executeTask` | Require explicit approval and the original handle. Remove it before awaiting execution to prevent double execution; reuse the planned steps and run context. | `state = handles.pop(handle); await execute(state)` | `(begin (hash-remove! handles handle) (execute state))` |
| `index.toOrchestrationPlan` | Convert preview steps into the existing shared plan shape with stable agent IDs and copied dependencies. | `[work_item(s) for s in steps]` | `(map step->work-item steps)` |
| `index.runTask` | Convenience wrapper: prepare, await approval/prior authorization, then execute. Comparisons require explicit opt-in. | `p = await prepare(); if await approve(p): await execute(p)` | `(when (approve? plan) (execute plan))` |
| `index.taskResult` | Map legacy reports to final UI assignments; separately summarize cancellation, failures, unresolved effects, and observation delivery. | `unresolved if unknown_effects else status` | `(cond [unknown-effects? 'unresolved] [else status])` |

## Dispatch and measurements

| Changed function / block | Plain-language behavior | Python parallel | Racket parallel |
|---|---|---|---|
| `callModel.callOpenAiStyle` | Keep legacy numeric fields while also preserving genuinely absent SDK usage as null. | `reported = usage.get('prompt_tokens')` | `(hash-ref usage 'prompt-tokens #f)` |
| `callModel.callGoogle` | Preserve nullable usage and include separately reported thinking tokens in known output counts. | `known_output = answer_tokens + thinking_tokens` | `(+ answer-tokens thinking-tokens)` |
| `callModel.callModel` | Combine the caller's cancellation signal with the existing deadline; return usage provenance; mocks are estimates. | Combine cancellation/deadline tasks; return counts plus source. | Pass a cancellation event through the worker call. |
| `adapters.apiAdapter.call` | Forward the signal and nullable/provenance-aware SDK usage rather than relabeling legacy zeros as observations. | `return Result(usage=reply.usage)` | `(result (reply-usage reply))` |
| `AgentCallError` constructor | Preserve safe category, attempt identity, execution outcome, and uncertain-effect metadata without raw provider text. | `CallError(category, attempt_id, effect_state)` | `(call-error category attempt-id effect-state)` |
| `adapters.callAgent`: preflight | Cancel/unavailable-before-send creates no outbound attempt. Allocate the attempt ID immediately before dispatch. | `check_ready(); attempt_id = uuid4()` | `(check-ready) (define attempt-id (new-id))` |
| `callAgent`: dispatch | Pass request/step/attempt identity and the AbortSignal to the selected adapter; stop waiting on cancellation and remove listeners afterward. | `try: await race(call(), cancelled()) finally: cleanup()` | `(dynamic-wind setup race cleanup)` |
| `callAgent`: evidence | Validate returned counts, emit a frozen structured observation, preserve null usage, and attach an invocation ID. Only completely reported, priced usage gets a configured-rate valuation. | `record(metadata); value = price if complete else None` | `(record! metadata) (if complete? price #f)` |
| `callAgent`: result | Return legacy answer fields on success; otherwise throw the safe error with effect state so the caller can distinguish a retry from reconciliation. | `raise CallError(...)` | `(raise (call-error ...))` |
| `adapters.createDispatchAdapter` / `.call` | Translate engine requests to the host Dispatch shape and translate its output/usage back. Host connection code owns CLI/local/API execution and permission policy. Possible writes default to conservative effect handling. | `await host_dispatch(mapped_request)` | `(host-dispatch mapped-request)` |
| `receipt.tokenUsage` | Sum known halves of partial reports, retain incomplete coverage, and put estimated counts in separate totals. | `total += count or 0; complete &= reported` | `(set! total (+ total (or count 0)))` |
| `receipt.costCoverage` | Sum known configured-rate valuations; the total remains null if any call is unvalued. This does not establish actual billing. | `total = None if missing else sum(known)` | `(if missing? #f (apply + known))` |
| `receipt.strongestEnabled` | Accept a capability-filtered pool while preserving Sharvesh's original strongest-model ranking. | `strongest(eligible_pool)` | `(strongest eligible-pool)` |
| `receipt.runWithReceipt` | Reuse an approved split without replanning; retain the receipt experiment; restrict comparison/judge candidates by capability and expose separate engine/experiment coverage. | `split = prepared or await plan(); await run(split)` | `(run (or prepared (plan)))` |

## Execution, quality evidence, and learning

| Changed function / block | Plain-language behavior | Python parallel | Racket parallel |
|---|---|---|---|
| `runPlan.shortError` | Return a safe category, not a truncated exception string. | `error.category if known else 'execution_error'` | `(if known? category 'execution-error)` |
| `runPlan.executeStep` | Keep the existing execution/backup/cascade flow; add shared invocation identity for error retries, separate invocation identity for an upgrade, and available pre-dispatch features. Stop automatic retries when an external effect is uncertain. | `retry(invocation_id=same_id, attempt_id=new_id)` | `(retry same-invocation (new-attempt-id))` |
| `executeStep`: assessment | Pin a verdict to the checked answer; a replacement has UNKNOWN quality until assessed independently. Retaining an answer does not create a PASS. | `replacement.verdict = 'UNKNOWN'` | `(set-verdict! replacement 'UNKNOWN)` |
| `runPlan.runStep` | Wrap execution with a terminal progress event and separate execution/quality outcomes. Cancellation is visible without redefining frozen legacy status fields. | `emit(status, verdict); return report` | `(emit! status verdict) report` |
| `runPlan.runPlan` / `tellListener` | Emit queue events; check cancellation between groups; retain wave/budget logic; use guarded delivery for sync or async callbacks; mark never-dispatched work appropriately. | `if cancelled: break; deliver(callback)` | `(unless cancelled? (deliver callback))` |
| `cascade.quickCheck` | Recognize an explicit first-line PASS/FAIL, not a word merely containing PASS. Drop free-form failure explanation from check notes. Keep UNKNOWN answer-retention behavior. | `re.fullmatch(r'PASS[.!]?', line)` | `(regexp-match? #rx"^PASS[.!]?$" line)` |
| `splitter.splitTask` | Allocate one logical invocation for the existing preferred-planner sequence; fallback attempts have distinct attempt IDs. | `invocation_id = uuid4(); for planner in planners: ...` | `(define invocation-id (new-id))` |
| `events.newRunContext` | Accept the host's run/request IDs and signal; initialize bounded-delivery bookkeeping. | `Context(run_id=provided or uuid4())` | `(context (or provided (new-id)))` |
| `events.record` | Freeze metadata, retain the event locally, and deliver it without letting observer failures reject work. | `events.append(freeze(event)); deliver(...)` | `(record-local! event) (deliver observer)` |
| `events.deliver` | Bound in-flight promises; count drops and sync/async failures; remove settled operations. | `if len(pending) >= limit: drops += 1` | `(when (>= pending-count limit) (count-drop!))` |
| `events.flushObservations` | Wait for pending delivery up to one second, then return honest pending/failure/drop counts. | `await wait(pending, timeout=1)` | `(sync/timeout 1 delivery-event)` |
| `learning.makeSnapshot` | Ignore non-finite token factors rather than letting Infinity enter shadow predictions. | `math.isfinite(factor) and factor > 0` | `(and (rational? factor) (> factor 0))` |
| `learning.jsonlFileSink` | Serialize writes, create private files, tighten file mode to 0600, and reject symlink targets; propagate write failures to delivery accounting. | `open_private_append(path); chmod(path, 0o600)` | `(file-or-directory-permissions path #o600)` |
| `feedback.createLearningObserver` / `.emit` | Retain bounded attempt metadata. Translate only genuine attributed PASS/FAIL checks with known versions into the existing Python observe protocol. Skip UNKNOWN/mock/unversioned evidence. | `target = attempts.get(checked_id); write(observe(target))` | `(define target (hash-ref attempts checked-id #f))` |

## Verification blocks

`testIntegration.ts` uses Node's test runner and synthetic adapters with network disabled. Its cases check prepare-only behavior, approval denial, single-use handles, simultaneous independent users, host-message identity, custom API dispatch, missing SDK usage, cancellation, unresolved writes, async observer failures, private ordered logs, capability validation, strict UNKNOWN checks, Python command attribution, retry correlation, opt-in comparisons, and pre-cancelled planning.

The existing picker/runner tests now delete originally absent environment variables during restoration. Assigning JavaScript `undefined` to `process.env` creates the string `"undefined"`, which incorrectly disables fixtures. Python parallel: `os.environ.pop(key, None)`; Racket parallel: `(putenv key #f)`. No routing expectation was weakened.

Type checking, all 16 integration cases, and the existing picker/cascade/runner/receipt suites pass offline. A separate synthetic round trip sends the actual TypeScript feedback command into the existing Python learner; it is not real model-quality evidence. Wrapper/splitter live-provider tests and actual signed-in connections remain outside this offline validation.

## Desktop parallelism and refreshed handoff tests

`prepareTask` accepts a per-request integer `maxParallelAgents` from 1 through 32 and copies it into `newRunContext`. `runPlan` uses that value for its existing wave group size, falling back to the environment setting. Selection, scoring, and dependencies stay unchanged. Python parallel: `group_size = context.max_parallel_agents or default_size`. Racket parallel: `(define group-size (or (context-max-parallel context) default-size))`.

In `tests/testAgents.ts`, `recording` declares its mocked adapter read-only because it records calls without external writes. Python parallel: `adapter.effects = "read-only"`; Racket parallel: `(hash 'effects 'read-only)`. The test `main` explicitly authorizes its fixture runs, enables the comparison experiment only where that experiment is asserted, and expects the additional execution/quality status fields. Python parallel: `run_task(..., execution_approved=True)`; Racket parallel: `(run-task task #:execution-approved #t)`. These changes adapt Sharvesh's handoff tests to the existing approval boundary; they do not authorize real user runs.
