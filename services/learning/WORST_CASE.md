# Deliberately wasteful router experiment

This local experiment runs the actual scikit-learn predictor and EMA learner around a deliberately bad **simulated** router. No real AI/provider API calls are made. All outcomes, checker verdicts, and rates are invented. It is a stress fixture, not Sharvesh's implementation or a claim to cover every possible worst case.

## Run it

From the repository root, after the Python setup:

```bash
.venv/bin/python -m quorum_learning.worst_case \
  --output .local/data/learning/worst-case-check
```

Choose a fresh output directory. The experiment saves `report.md`, `report.json`, per-task `decisions.json`, a model artifact, and a private EMA database. The output directory is private by default and ignored when placed under `.local/`. Existing outputs are never overwritten. Reports from the development run are local; run the command to reproduce them on another checkout.

## Four policies

1. **Wasteful placeholder:** ignore the task and user weights, always choose the highest-rate synthetic model, and dispatch three identical copies sequentially. Extra copies are defined not to improve the final answer in this fixture.
2. **Deduplication only:** use that same model once. This is a deterministic repair control, not an ML achievement.
3. **Price only:** use the lowest-rate model once, without ML. This checks whether simple pricing rules explain the savings.
4. **ML-assisted sandbox:** remove the duplicate calls explicitly, then rank candidates using predicted token cost and estimated checker PASS probability under the chosen user weights.

The sandbox score is `costWeight * (1 - cost / singleStrongModelCost) + qualityWeight * adequacy`. Selection uses predicted cost/probability; evaluation uses the separate simulated outcomes. PASS/FAIL supplies binary adequacy for this fixture. It is not a validated conversion to Sharvesh's 1–5 quality scale. The placeholder omits his quality bars, upgrade cascade, splitting, and dependency waves. Their costs and effects are not measured here.

## Dataset and separation

The generator creates candidate outcomes for 48 synthetic project groups. Training uses the first 32 groups, with an internal grouped train/test split. External policy evaluation uses the remaining 16 groups: 32 task decisions, three candidate models per task. Those external outcomes are not used for fitting or selection. An automated test changes future outcomes while keeping features fixed and confirms the selected candidate does not change.

New group IDs still follow the same synthetic task templates and invented performance formulas. This is not a demonstration of generalization to real or structurally unfamiliar projects. Training has observations from all three simulated alternatives; logs from only the wasteful router would not automatically reveal the cheaper alternatives' outcomes.

## Observed deterministic development run

Across the 32 external task decisions, costs below are **simulated USD**:

| Policy | Calls | Simulated cost | Supplied checker PASS |
|---|---:|---:|---:|
| Wasteful placeholder | 96 | 5.867760 | 32/32 |
| Deduplication only | 32 | 1.955920 | 32/32 |
| Price only, no ML | 32 | 0.016901 | 15/32 |
| ML: 90% cost / 10% adequacy | 32 | 0.016901 | 15/32 |
| ML: 50% cost / 50% adequacy | 32 | 0.166091 | 22/32 |
| ML: 10% cost / 90% adequacy | 32 | 1.148735 | 32/32 |

Removing duplicate calls explains two-thirds of the original savings by itself. At 90/10, the ML makes the same choices as the price-only control: do not attribute a benefit over that rule to learning. It saves money but accepts many FAIL outcomes when no hard adequacy requirement or cascade is simulated.

At 10/90, the ML chooses more expensive candidates than the price-only policy and preserves all 32 PASS outcomes in this constructed sample. Its simulated cost is about 41.3% below the deduplicated highest-rate baseline. That is useful evidence that the pipeline responds to preferences on this fixture, not evidence of real savings or calibrated quality.

The JSON report preserves all five weight profiles, model-choice counts, fallback counts, changes in weighted utility versus both rule controls, and the gap from the best observed candidate within this simulated candidate set. Negative outcomes are not hidden or forced into a passing benchmark.

## Other failure probes

- A supplied FAIL updates the actual SQLite-backed EMA from 4.0 to 3.6.
- Delivering the same feedback again leaves the sample count at one.
- A write with unknown outcome is recorded without lowering content quality.
- An unseen model version and out-of-range context return fallback directives with no invented cost prediction.

## Attribution and limitations

The redundant-dispatch finding is an explicit trace rule for a known one-step, no-retry fixture. It is not a learned duplication detector, and repeated operations in real workflows may be legitimate. The code does not learn to rewrite the router or discover causal repairs automatically.

The report isolates deterministic repairs, a simple price rule, and ML-assisted ranking so their contributions can be distinguished. Production validation still needs real labeled outcomes, the actual quality-bar/cascade behavior, realistic overhead, probability calibration, and held-out projects/time periods. Synthetic artifacts remain `routingEligible: false`.

See [SCIKIT.md](SCIKIT.md) for predictor limits and [WALKTHROUGH.md](WALKTHROUGH.md) for function explanations and Python/Racket parallels.
