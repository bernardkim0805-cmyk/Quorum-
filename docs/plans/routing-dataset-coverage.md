# Routing-engine dataset coverage supplement

Status: coverage plan derived from [Sharvesh's supplied design](../reference/routing-engine-sharvesh.md). No additional task runs, provider calls, or training are performed here.

The 120-family work catalog is broad, not exhaustive. This supplement adds engine-mechanism tests that generic task categories do not cover. Keep task family, domain, step type, difficulty, criticality, model version, table version, objective version, and feedback provenance separate.

## Required engine coverage

| Dataset slice | Required cases |
|---|---|
| Step taxonomy | All six types: summarize, research, write, code, plan, check; mixed-type tasks; ambiguous mapping; a work family that requires several types |
| Split/no-split | One simple step versus multi-step plans; 1 and 6 step boundaries; invalid zero or more-than-six steps; missing fields; repeated IDs; unsupported types |
| Dependency validation | Chains, forks, joins, independent steps, cycles, unknown dependencies, failed prerequisite, and missing prerequisite output |
| Quality bars | Each step type × easy/medium/hard difficulty; base 3 versus 4; clamping; critical versus ordinary checks |
| Preference discontinuity | Quality weight immediately below 0.6, equal to 0.6, and immediately above 0.6; changed eligibility despite tiny weight difference |
| Objective mapping | Cheap/Balanced/Best three-weight presets; custom weights; monetary savings computed from tokens at model-specific rates; speed preference; conflicting explicit constraints |
| Eligibility | Exactly at bar, just below, just above; one eligible model; several eligible models; none available; selected model unavailable |
| Weighted scores | Known arithmetic examples; ties; nearly equal scores; normalized bounds; more expensive-than-baseline model; zero/unavailable baseline cost |
| Cost and usage | Unequal input/output rates, long outputs, missing/partial usage, hidden/reasoning/cache token categories, price version changes, estimate versus actual divergence |
| Context growth | Long dependency outputs at 5,999/6,000/6,001 characters; several dependencies; truncation removes essential information; original task repeated per step |
| Parallel waves | One worker; several workers; long/short mixed steps; fork-join waits; dependency-ready scheduling versus whole-wave barriers |
| Budget enforcement | Splitter/checker/upgrade overhead, concurrent budget reservation, near-cap dispatch, incomplete usage, fallback spend, and budget exhaustion midway |
| Timeouts and retries | Before-send failure, in-flight timeout, one allowed retry, exhausted retry, provider outage, cancellation, and lost write confirmation |
| Cascade trigger | Estimated quality equals the bar versus exceeds it; critical checking behavior; PASS, FAIL, malformed or missing verdict |
| Basic answer checks | Empty answer; 39/40/41 characters; short-but-valid answer; long-but-unhelpful answer; different language lengths; validation supplied by responsible agents |
| Upgrade selection | Better eligible model exists; none exists; multiple equal choices; fallback caused by quality versus operational error; upgrade itself fails |
| Original-model attribution | Feedback for original attempt versus upgraded attempt; checker identity/version; failed model quality update, with no accidental update to final model |
| EMA arithmetic | Cold-start score, FAIL/PASS observations, repeated same feedback, mixed sequences, 1–5 bounds, and updates near eligibility thresholds |
| EMA delivery integrity | Duplicate event, out-of-order observation, missing observation, restart/replay, persisted table version, and deterministic update ordering |
| Feedback strength | Structured PASS/FAIL versus free-text note; missing check; disagreeing check/judge/user; unreliable checker; no model judgment available |
| Run-versus-step credit | Low overall run score caused by one step versus several; judge unable to attribute; no automatic whole-run label copied onto all steps |
| Selection bias | Borderline-only checking, rarely selected model, unobserved model/type cells, and stale estimates; unchecked is not PASS |
| Reliability and speed | Timeout affects reliability separately from content quality; changing latency distribution; cold/warm process; provider/model revision |
| Receipt baselines | Measured engine versus measured single strongest-model call; same-step hypothetical comparison separately labeled; estimate-only baseline; baseline fails |
| Receipt scope | Splitter, steps, checks, upgrades, retries, coordination, baseline experiment, and external judging costs separately tagged; no selective omission |
| Learning effect | New table changes eligibility/routing; held-out improvement; harmful update; preference-dependent improvement; rollback to prior table |
| Optional answer cache | Similar phrasing with changed facts, permissions, source snapshot, or user settings; false cache hit; stale answer; cache overhead; source threshold is uncalibrated |
| Distribution shift | New work family/domain, unseen model, new language, longer context, changed prices, changed user weights, and later-time evaluation |

## Initial observation grid

For each active model version, track observations across six step types and three difficulty levels. With eight listed models, that is **144 model/type/difficulty cells before** adding criticality, preferences, or project scales. The source's count of seven versus eight models must be resolved before populating the actual registry.

Sample counts in this grid show coverage, not a guarantee of statistical sufficiency. The router initially stores a model-by-step-type score, so retain difficulty and criticality in raw records for analysis even if the first moving average pools them. Do not fabricate observations for unexecuted cells.

The suggested 20–40 demo tasks may touch several cells each and are useful for a smoke demonstration. They are not enough evidence by themselves to claim that every model is calibrated or that every work family has a reliable preferred plan.

## Practical dataset layers

1. **Synthetic arithmetic fixtures:** known bars, scores, EMA updates, event accounting, and labels relative to declared candidate outcomes. No claim about real model quality.
2. **Step calibration observations:** actual step attempts with model version, supplied validator/checker feedback, uncertainty, sample counts, usage, latency, and structured upgrade attribution.
3. **Preference-sensitive routing comparisons:** compare eligible alternatives with the same task/context and versioned user objective. Compute monetary cost from token counts and model-specific input/output rates; retain raw counts for diagnostics. Include equal-count/different-price and different-count/equal-cost cases so a raw-count reduction is not mistaken for a bill reduction.
4. **Whole-run receipt comparisons:** actual complete engine runs against the declared baseline protocol, with overhead and failed/unknown outcomes preserved.
5. **Learning validation:** evaluate staged quality-table updates on held-out task/project lineages and time periods; retain regressions and rollback evidence.

Raw project inputs and real run records remain ignored. All weight variants and near-duplicate tasks stay grouped when splitting data. Derived synthetic examples and this catalog can be tracked.

## Next implementation boundary

Start by adapting `onStepDone(report)` to an append-only observation record with real run/attempt correlation and structured check/upgrade signals. Implement and verify the moving-average update before considering a larger learned predictor. Use monetary cost derived from token usage as clarified by the user, and resolve mandatory quality-bar behavior with the router owner first. Do not rebuild the splitter, scheduler, cascade, or answer validators on the ML side.
