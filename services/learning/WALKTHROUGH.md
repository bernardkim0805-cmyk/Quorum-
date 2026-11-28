# Implementation walkthrough

The core accepts supplied feedback, updates one model/version/step score, and persists both the update and its deduplication receipt together. Python examples describe the actual implementation. Racket examples are equivalent ideas or explicitly labeled pseudocode; no Racket runtime was added.

## models.py: types and validation

- **`Identifier`, `Score`, `StepType`, `FailureCategory`:** constrain IDs, finite 1–5 scores, six supported step types, and the adapter category vocabulary. Python parallel: check membership with `value in allowed`; Racket: `(member value allowed)`. The schema applies the numeric range as well as membership checks.
- **`StrictModel`:** sets strict typing, rejects extra fields, rejects nonfinite floats, and freezes validated objects. Python parallel: a validated frozen dataclass; Racket parallel: an immutable struct checked by contracts. There is no implicit conversion of the string `"4"` into a feedback number.
- **`ScoreKey`, `Seed`, `Get`:** share the model/version/step key; a seed supplies a prior and get only reads. Python parallel: records keyed by `(model_id, version, step_type)`; Racket parallel: a hash keyed by `(list model-id version step-type)`. Explicit JSON aliases preserve camelCase at the integration boundary.
- **`Feedback`:** carries event/run/attempt identity, assessment producer/version, and a structured signal. Python parallel: a typed event dictionary; Racket parallel: a transparent event struct. Content, prompts, API configuration, and free-text notes are not fields in this protocol.
- **`Feedback.check_signal_fields`:** two equivalence checks require a score exactly for `step_score` and a failure category exactly for `operational_error`. Python parallel: `(signal == "step_score") == (score is not None)`; Racket parallel: `(equal? (equal? signal "step_score") (not (false? score)))`. A mismatched pair raises validation failure before the database is changed.
- **`Snapshot`, `Command`, `COMMAND_ADAPTER`:** choose one of four command schemas using its `command` field. Python parallel: dispatching on a dictionary tag; Racket parallel: `match` on a tagged value. Unsupported tags, including a whole-run rating, are rejected.

## learner.py: each function

### `QualityLearner.__init__`

Creates the local parent directory, creates/protects the database file, and opens SQLite in explicit transaction mode. It uses parameter-independent schema statements to create score and feedback tables, then checks/pins schema version 1. Unsupported schemas fail without applying a migration. Initialization failure closes the connection.

Python parallels: `Path.mkdir`, `sqlite3.connect`, and a context-managed transaction. Racket pseudocode: `(make-directory* private-dir)` followed by `(sqlite3-connect ...)` and `(call-with-transaction connection initialize-schema)`.

The score table isolates model/version/step cells. The feedback table has a unique event ID and a nullable unique quality-attempt ID. That second constraint prevents two quality grades for the same evaluated attempt even if their event IDs differ. Python parallel: two uniqueness indexes; Racket parallel: database uniqueness constraints rather than an in-memory hash that disappears at restart.

### `QualityLearner._transaction`

Starts `BEGIN IMMEDIATE` before reads that determine a write. That serializes competing writers. Exceptions roll back; normal completion commits. This makes checking for a duplicate and changing a score one atomic action.

Python parallel: `with transaction: read_then_write()`. Racket pseudocode: `(call-with-transaction connection read-then-write)`, configured to acquire the write transaction before the read.

### `QualityLearner.close`

Closes the owned SQLite connection. Python: `connection.close()`; Racket: `(disconnect connection)`.

### `QualityLearner._read`

Selects one score using bound SQL parameters for all three key components. Values cannot become SQL syntax. Python: `execute(sql, (model, version, step))`; Racket: `(query-maybe-row connection sql model version step)`.

### `QualityLearner._public`

Turns a database row into the public camelCase score record. It includes the original prior, learned value, sample count, and per-cell score version. Python: construct a dictionary; Racket: construct a hash with corresponding fields. No internal feedback payload is included.

### `QualityLearner.get_quality`

Reads the selected cell, returning null if it was never seeded. Python: `None if row is None else record`; Racket: `(if row (row->record row) #f)`. Missing data never silently becomes a quality score of zero or an invented benchmark prior.

### `QualityLearner.seed`

Within one transaction, look up the key. Insert a new prior if absent; return the learned cell if its original seed matches; reject a different prior. Restarting setup therefore cannot erase accumulated observations.

Python parallel: `if key not in scores: scores[key] = prior`, plus an explicit mismatch error. Racket parallel: `(unless (hash-has-key? scores key) (hash-set! scores key prior))`, with a separate equality check for an existing seed. SQLite makes that pattern durable and transactional.

### `QualityLearner.observe`

1. Serialize validated feedback canonically and hash it. This distinguishes an exact event replay from changed content using the same event ID. Python: `sha256(canonical_json)`; Racket pseudocode: `(sha256 (canonical-json event))`.
2. Acquire the write transaction and look up the event. Exact replays return the original receipt marked duplicate without applying an update. Conflicting payloads raise `event_conflict`. Python: a dictionary-style ID lookup plus equality check; Racket: `hash-ref` plus `equal?` before any mutation.
3. Require a seeded score. For quality signals, also reject a second grade for the evaluated attempt. Python: existence queries; Racket: `query-maybe-row` checks. Failed validation leaves no partial update.
4. Map PASS to 4, FAIL to 2, or use the supplied step-specific score. Operational errors bypass quality updating. Python: a signal-to-value dictionary; Racket: `(match signal ["check_pass" 4] ["check_fail" 2] ...)`.
5. Apply `0.8 * old_score + 0.2 * observation`, clamp to 1–5, and round to twelve decimal places for stable receipts. Python: `max(1, min(5, .8 * old + .2 * observed))`; Racket: `(max 1 (min 5 (+ (* .8 old) (* .2 observed))))`. The SQL update increments the cell's sample count once.
6. Create a receipt containing old/new score information and whether anything changed. Insert it with the feedback and commit alongside the score change. Python parallel: update a record and append an audit entry in one transaction; Racket pseudocode: `(call-with-transaction connection (lambda () (update-score!) (insert-receipt!)))`.

For example, `4 * 0.8 + 2 * 0.2 = 3.6`. A timeout does not enter this calculation. A grade belongs to the original evaluated attempt, not the checker or upgraded answer.

### `QualityLearner.snapshot`

Reads all cells in deterministic order, converts them to public records, and hashes their contents to identify the table snapshot. It includes the EMA version and coefficient. Python: `sorted_rows -> list -> content_hash`; Racket pseudocode: `(hash-content (map row->record (query-rows ...)))`. The hash is a content identifier, not proof that a model is good or an automatic promotion command.

## __main__.py: process bridge

### `execute`

Bounds and validates one JSON command, dispatches to seed/get/observe/snapshot, and returns a JSON-compatible result. Validation, domain conflicts, and storage errors become fixed error codes. It does not print raw rejected values or exception details.

Python parallel: `try: validate(); dispatch() except KnownError: safe_code`. Racket parallel: `with-handlers` around validation and `match` dispatch. The four dispatch branches call the existing methods instead of duplicating their update logic.

### `main`

Parses the local database path, opens the learner, then reads bounded binary lines from stdin. Oversized lines are drained without parsing, invalid UTF-8 is rejected, and every command gets one flushed JSON response. A `finally` block closes the learner; startup failures return a sanitized error and a nonzero exit code.

Python parallels: `readline(limit)`, `decode("utf-8")`, `print(..., flush=True)`, and `finally`. Racket pseudocode: a bounded port-read loop, `bytes->string/utf-8`, `write-json`/`flush-output`, and `dynamic-wind` for cleanup. The module guard starts the CLI only when invoked as a program.

## Tests: each function and the behavior it verifies

| Function | Purpose | Python / Racket parallel |
|---|---|---|
| `setUp` | Create isolated temporary state and a synthetic prior | `TemporaryDirectory` / temporary directory plus test fixture |
| `tearDown` | Close state and remove temporary files | `cleanup()` / `dynamic-wind` cleanup |
| `feedback` | Construct a validated synthetic event, varying selected fields | dictionary merge / `hash-set` |
| `test_failure_persists_and_reseeding_cannot_erase_learning` | Verify 4 → 3.6, restart persistence, immutable seed, private permissions | `assertEqual` / RackUnit `check-equal?` |
| `test_feedback_isolated_by_model_version_and_step_type` | Ensure changes affect only the intended score key | table-key lookup assertions / hash-key checks |
| `test_event_replays_are_idempotent_and_conflicts_roll_back` | Prevent duplicate learning and conflicting-event mutation | `assertRaisesRegex` / `check-exn` |
| `test_same_attempt_cannot_be_graded_twice_even_with_new_event_id` | Prevent correlated regrading from becoming a second sample | uniqueness assertion / database unique-key test |
| `test_operational_errors_never_lower_quality` | Separate timeout/network/unknown outcome/rate limits from quality | looped assertions / `for` with `check-equal?` |
| `test_strict_validation_rejects_ambiguous_untrusted_and_run_level_feedback` | Reject invalid signals/numbers/extra data without echoing a canary | `subTest` / table-driven RackUnit cases |
| `test_unknown_scores_are_explicit_and_unknown_feedback_does_not_create_priors` | Unknown model versions stay unseeded | `assertIsNone` / check the missing-value sentinel |
| `test_explicit_step_scores_stay_bounded_and_snapshot_has_stable_version` | Verify bounds, counts, and repeatable snapshot identity | repeated numeric assertions / `for` with range checks |
| `test_concurrent_writers_do_not_lose_updates` | Both independently connected writers contribute exactly once | executor plus final-count assertion / threads plus transactional writes |
| Nested `observe_in_process_connection` | Give each concurrent writer its own connection and close it | `try/finally` / `dynamic-wind` |
| `test_json_lines_bridge_recovers_after_invalid_input_and_persists` | Verify the real subprocess protocol and input redaction | `subprocess.run` / subprocess ports and JSON reads |

## Supporting files

`pyproject.toml` defines package discovery and the CLI entry point. `requirements.lock` pins the verified runtime dependencies. `.gitignore` excludes the Python environment, generated files, and SQLite state. The synthetic JSON-lines example follows seed → observe → get → snapshot. These are packaging/configuration blocks rather than additional learning functions.

## Scikit-learn extension: records.py

`CandidateFeatures` whitelists model/version, task family, step type, difficulty, context characters, dependency count, and requested output length. Python parallel: a typed feature dictionary; Racket parallel: a contracted immutable feature struct. Count fields reject negatives, booleans, and unreasonable magnitudes; the feature pipeline never reads realized outcomes.

`ExecutionRecord` holds separate observed outcomes, explicit origin, lineage, usage coverage, and checker provenance. **`check_outcomes`** verifies that complete usage has both counts and that a verdict has a confirmed response and checker identity/version. Python parallel: boolean equivalence and required-field checks; Racket parallel: `equal?` on completeness predicates plus `unless`/contract failures. Unknown writes cannot become PASS training labels.

`Pricing` carries finite nonnegative input/output rates and their version. `PredictionRequest` pairs rates with pre-dispatch features. **`check_pricing_key`** rejects rates for a different model/version. Python: tuple equality; Racket: `(equal? (list model version) (list priced-model priced-version))`. No actual provider configuration or rates are hardcoded.

## Scikit-learn extension: predictor.py

### `feature_rows`

Extracts only the eight named feature fields into a stable column order. Python: `[[record[name] for name in names] ...]`; Racket: nested `for/list` with `hash-ref`. Explicit selection prevents labels, run IDs, and realized token counts from entering the predictor.

### `make_pipeline`

Builds a fresh categorical encoder plus numeric passthrough, followed by the chosen estimator. Encoder fitting happens inside model fitting on training rows. Python: `Pipeline([preprocess, estimator])`; Racket pseudocode: compose a fitted categorical transform and predictor, keeping their learned state together. A fresh pipeline per target avoids accidentally sharing fitted preprocessing state.

### `read_records`

Reads bounded binary JSON lines, validates each record, and rejects duplicate record/attempt IDs or a run assigned to different task groups. Python: a streaming loop with sets and a run-to-group dictionary; Racket: port iteration with sets and `hash-ref`. The size/row bounds prevent this initial in-memory trainer from silently consuming a gigabyte corpus.

### `training_support`

Collects training-only category vocabularies, model/version/step combinations, and numeric min/max values. Python: set comprehensions and `min`/`max`; Racket: `for/set` and `apply min`/`apply max`. These define conservative serving support, not confidence intervals.

### `unsupported_reason`

Checks category membership, the model/version/step tuple, and numeric bounds. Python: `value in vocabulary` and `low <= value <= high`; Racket: `set-member?`/`member` and `(<= low value high)`. Any unsupported dimension returns a fallback reason before inference.

### `pass_probabilities`

Finds which classifier output column represents label 1, then reads that column. Python: `classes.index(1)`; Racket pseudocode: find the index of the PASS class and select that probability. Training requires both classes, so it does not assume a single-class model has the same output layout.

### `train`

1. Check nonempty data, explicit origin, duplicates, consistent lineage, and minimum group count. Python: set/count guards; Racket: set membership/count checks with contract failures. Mixed real/synthetic data is rejected; synthetic training requires explicit opt-in.
2. Split by whole task group using a fixed seed. Python: `GroupShuffleSplit`; Racket pseudocode: partition unique group IDs, then select all their records. Related candidate and weight variants remain together.
3. Build separate labeled subsets for quality and token targets. Unknown/failed operations do not become cheap successful examples. Missing labels/usage are counted. Require both PASS/FAIL classes and a consistent checker version. Python: filtered lists plus explicit counters; Racket: `filter` and `for/sum`.
4. Construct and fit the classification and multi-output regression forests with preprocessing. Python: `.fit(X_train, y_train)`; Racket pseudocode: `(fit predictor training-features training-labels)`. Numeric outcome columns become targets, never input features.
5. Fit simple prior/mean predictors and compute held-out Brier loss, accuracy, and separate token errors. Python: metric functions over held-out arrays; Racket pseudocode: compare prediction/label pairs and average the selected loss. No invented metric is called real routing savings.
6. Record support, source, coverage, group membership, and dataset hash. Python: canonical JSON plus SHA-256; Racket pseudocode: content hashing of a versioned report. This permits traceable data/model comparisons.
7. Create a fresh private artifact directory and save models plus manifest with restricted file permissions. Python: exclusive directory creation, `joblib.dump`, and JSON output; Racket pseudocode: create a private candidate directory, serialize trusted state, and write metadata. Existing artifacts are not silently overwritten. `routingEligible` stays false.

### `LocalPredictor.__init__`

Reads the local manifest, checks format/scikit-learn/feature versions and file hash, then loads the trusted local bundle. Python: equality/hash checks before `joblib.load`; Racket pseudocode: validate artifact metadata before deserializing. The hash detects damage; it does not make an untrusted Python artifact safe.

### `LocalPredictor.predict`

Checks both targets' training support. Unsupported requests return the existing-router/EMA fallback with no invented estimates. Otherwise, predict PASS probability and token counts, then calculate single-attempt USD cost from supplied rates. Python: `(input_tokens * input_rate + output_tokens * output_rate) / 1_000_000`; Racket: `(/ (+ (* input-tokens input-rate) (* output-tokens output-rate)) 1000000)`.

The result labels synthetic models `smoke_only` and real models `offline_candidate`. It reports uncalibrated probability, no automatic 1–5 quality conversion, price version, and single-attempt scope. All outputs remain advisory.

## Synthetic data and predictor CLI

**`make_synthetic_records`** constructs deterministic fake projects, candidate models, feature variations, and invented outcomes using a local random generator. Python: `random.Random(42)` and nested loops; Racket pseudocode: a local seeded generator with nested `for/list`. Every record is marked synthetic, has unique IDs, and includes synthetic checker provenance. The formula is a smoke-test generator, not a simulated proof of actual model ability.

**`predictor_cli.main`** exposes three explicit paths: `demo` creates a new private JSONL dataset; `train` validates/splits/fits/saves a candidate; `predict` reads a bounded JSON request and returns an advisory result. Python: argparse dispatch and fixed-code exception handling; Racket pseudocode: `command-line` plus `match` and `with-handlers`. Files are not overwritten, invalid requests do not echo input, and the process returns a nonzero exit code on failure.

`pyproject.toml` now declares scikit-learn, NumPy, and Joblib alongside Pydantic and adds the predictor entry point. The lock file pins the installed dependency versions. `examples/prediction.json` contains only synthetic model IDs and invented rates. The existing source archive already includes this service directory while excluding private/generated state.

## Predictor tests: each function

| Function | Purpose | Python / Racket parallel |
|---|---|---|
| `setUpClass` | Train one isolated synthetic artifact for the test class | class fixture / suite setup |
| `tearDownClass` | Remove the test artifact directory | temporary cleanup / `dynamic-wind` cleanup |
| `request` | Build a validated synthetic request with optional feature variants | dictionary merge / `hash-set` |
| `test_training_groups_disjoint_and_outcomes_are_not_features` | Verify group isolation, feature whitelisting, and metric coverage | set intersection assertions / `set-intersect` checks |
| `test_synthetic_prediction_is_advisory_and_cost_uses_rates` | Verify smoke-only state, cost arithmetic, changed prices, and reload behavior | `assertAlmostEqual` / approximate RackUnit checks |
| `test_unknown_model_version_family_or_scale_falls_back` | Unknown or unsupported features produce no prediction | table-driven assertions / `for` over cases |
| `test_synthetic_training_requires_opt_in_and_mixed_origins_are_rejected` | Enforce provenance boundaries | exception assertions / `check-exn` |
| `test_sparse_or_single_class_labels_fail_without_creating_model` | Reject insufficient coverage and labels | exception assertions / contract-failure tests |
| `test_outcomes_and_assessment_provenance_are_validated` | Reject ambiguous outcomes, mismatched rates, and incompatible graders | schema validation assertions / contracted-struct checks |
| `test_duplicate_attempts_and_inconsistent_grouping_are_rejected` | Prevent repeated observations and group leakage | set/mapping checks / set/hash invariants |
| `test_model_integrity_check_precedes_deserialization` | Corrupted state fails before model loading | file-copy/hash test / serialized-file integrity check |
| `test_failed_or_unknown_operations_and_missing_usage_are_counted_not_zero_filled` | Preserve operational exclusions and measurement coverage | count assertions / `for/sum` assertions |
| `test_real_cli_demo_train_and_prediction_and_error_redaction` | Exercise the full local process interface and reject a canary without echoing it | subprocess JSON checks / subprocess-port tests |

## Deliberately bad router: worst_case.py

- **`prediction_request`:** pairs a candidate's pre-dispatch features with the invented rate table. Python: construct and validate a dictionary; Racket: construct a contracted request hash. No future outcome fields are copied into the request.
- **`observed_cost`:** reads complete simulated usage after selection and applies the input/output rates. Missing usage is an error, not zero. Python: multiply/add/divide; Racket: `(/ (+ (* tokens-in rate-in) (* tokens-out rate-out)) 1000000)`.
- **`preference_utility`:** validates the sandbox objective and computes weighted cost savings plus binary adequacy. Python: `wc * (1 - cost / baseline) + (1 - wc) * adequacy`; Racket: `(+ (* wc (- 1 (/ cost baseline))) (* (- 1 wc) adequacy))`. This is a toy evaluation objective, not a 1–5 quality conversion.
- **`worst_case_choice`:** intentionally ignores preferences and selects the highest output-rate model, scheduling three redundant copies. Python: `max(candidates, key=rate)`; Racket: `(argmax rate candidates)`, with an explicit copies field of three. It does not inspect future usage or verdicts.
- **`assisted_choice`:** obtains predictions for all candidates, returns a fallback when coverage is missing, otherwise picks the best predicted preference utility and schedules one copy. Python: a predicted-score `max`; Racket pseudocode: `(argmax predicted-utility candidates)`. Removing copies is an explicit intervention; candidate ranking uses the real predictor but synthetic data.
- **`evaluate_choice`:** after a decision, uses its separate simulator usage and checker verdict to calculate cost and observed utility. Python: apply a selected policy to the outcome table; Racket pseudocode: look up the chosen candidate and evaluate its receipt. This separation is tested by changing outcomes without changing the selection.
- **`trace_findings`:** flags redundant dispatch and excess cost under this fixture's known one-step/no-retry contract. Python: a guarded list; Racket: `(if redundant? findings '())`. It is a deterministic rule, not ML diagnosis.
- **`summarize`:** aggregates calls, monetary cost, PASS count/rate, mean utility, and model-selection counts. Python: sums and `Counter`; Racket: `for/sum` and a frequency hash. Task-level PASS is counted once even for three identical copies.
- **`ema_stress_checks`:** seeds the real learner, submits a FAIL, replays it, and submits an unknown-outcome operational event; it reads the final score and closes the database. Python: calls inside `try/finally`; Racket: `dynamic-wind` around the same state transitions. The report records observations instead of assuming the checks passed.
- **`run_benchmark`:** creates disjoint training/external-evaluation groups; trains a synthetic artifact; groups candidate records into task decisions; compares the wasteful, deduplicated, price-only, and ML-assisted policies under five profiles; records actual simulated utility and regret; probes fallback/EMA behavior; writes private JSON and Markdown reports. Python: grouped lists, loops, and dictionaries; Racket: `group-by`, `for/list`, and hashes. Oracle outcomes are read only during evaluation. Savings versus both simple controls keep explicit rule repairs distinguishable from ML contributions.
- **`main`:** parses output/group-count arguments, invokes the benchmark, and returns fixed error codes for invalid limits, existing output, or file failures. Python: argparse plus exception handling; Racket: `command-line` plus `with-handlers`. It makes no API calls and does not overwrite prior results.

The constants specify invented model rates and fixed preference profiles; the module guard starts the experiment only when invoked as a program.

## Worst-case tests: each function

| Function | Purpose | Python / Racket parallel |
|---|---|---|
| `setUpClass` | Run one temporary experiment for the suite | class fixture / suite setup |
| `tearDownClass` | Remove temporary outputs | cleanup / `dynamic-wind` cleanup |
| `test_bad_router_repeats_three_times_and_rules_isolate_that_saving` | Verify exact call/cost multiplication and separately attributed rule findings | arithmetic assertions / RackUnit equality checks |
| `test_external_evaluation_is_separate_and_results_stay_synthetic` | Verify distinct groups, zero actual API calls, advisory flags, and permissions | set intersections / `set-intersect` and file-mode checks |
| `test_profiles_change_choices_and_observed_quality_is_not_hidden` | Verify preference-sensitive behavior and visible PASS losses without requiring universal ML improvement | comparison assertions / ordered RackUnit checks |
| `test_selection_cannot_read_simulated_future_outcomes` | Alter future usage/verdicts and confirm unchanged predictions/selections | immutable record rebuilding / copied hashes with changed outcome fields |
| `test_ema_and_fallback_probes_exercise_real_learner` | Verify the observed score, duplicate count, unknown-write handling, and fallback | result assertions / hash-field checks |
| `test_utility_handles_weight_extremes_without_quality_score_conversion` | Verify objective endpoints, floating-point arithmetic, and invalid limits | approximate equality / RackUnit approximate numeric checks |
