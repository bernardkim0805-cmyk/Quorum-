"""Deliberately wasteful synthetic router, evaluated without external API calls."""

import argparse
from collections import Counter
import json
from pathlib import Path

from .learner import LearningError, QualityLearner
from .models import Feedback, Get, Seed
from .predictor import LocalPredictor, train
from .records import ExecutionRecord, PredictionRequest
from .synthetic import make_synthetic_records

# Invented USD rates per million tokens. These are not provider prices.
PRICES = {"synthetic-model-0": (0.1, 0.5), "synthetic-model-1": (1.0, 5.0),
          "synthetic-model-2": (8.0, 40.0)}
PROFILES = [("cost-90-quality-10", 0.9), ("balanced-50-50", 0.5),
            ("cost-10-quality-90", 0.1), ("cost-only", 1.0), ("quality-only", 0.0)]


def prediction_request(record: ExecutionRecord) -> PredictionRequest:
    input_rate, output_rate = PRICES[record.features.model_id]
    return PredictionRequest.model_validate({
        "features": record.features.model_dump(by_alias=True),
        "pricing": {"modelId": record.features.model_id, "modelVersion": record.features.model_version,
                    "pricingVersion": "invented-stress-rates-v1", "inputUsdPerMillion": input_rate,
                    "outputUsdPerMillion": output_rate},
    })


def observed_cost(record: ExecutionRecord) -> float:
    """Read simulator outcomes only after selecting a candidate."""
    if not record.usage_complete or record.actual_input_tokens is None or record.actual_output_tokens is None:
        raise LearningError("simulation_usage_missing")
    pricing = prediction_request(record).pricing
    return (record.actual_input_tokens * pricing.input_usd_per_million +
            record.actual_output_tokens * pricing.output_usd_per_million) / 1000000


def preference_utility(cost: float, adequacy: float, baseline_cost: float, cost_weight: float) -> float:
    """Sandbox proxy objective; PASS adequacy is not a 1–5 quality rating."""
    if baseline_cost <= 0 or not 0 <= cost_weight <= 1 or not 0 <= adequacy <= 1 or cost < 0:
        raise LearningError("invalid_simulation_objective")
    return cost_weight * (1 - cost / baseline_cost) + (1 - cost_weight) * adequacy


def worst_case_choice(candidates: list[ExecutionRecord]) -> dict:
    """Ignore the task/preferences, pick the highest-rate model, repeat three times."""
    if not candidates:
        raise LearningError("no_simulation_candidates")
    selected = max(candidates, key=lambda record: PRICES[record.features.model_id][1])
    return {"record": selected, "copies": 3, "mode": "deliberately_wasteful"}


def assisted_choice(candidates: list[ExecutionRecord], predictor: LocalPredictor, cost_weight: float) -> dict:
    """Explicit sandbox intervention: remove duplicates, rank predicted outcomes."""
    fallback = worst_case_choice(candidates)
    predictions = [(record, predictor.predict(prediction_request(record))) for record in candidates]
    if any(result["status"] == "fallback" for _, result in predictions):
        return {**fallback, "mode": "fallback_to_placeholder"}
    baseline_id = fallback["record"].record_id
    baseline_cost = next(result["expectedCostUsd"] for record, result in predictions if record.record_id == baseline_id)
    selected, prediction = max(predictions, key=lambda pair: preference_utility(
        pair[1]["expectedCostUsd"], pair[1]["estimatedPassProbability"], baseline_cost, cost_weight,
    ))
    return {"record": selected, "copies": 1, "mode": "synthetic_shadow_choice",
            "prediction": prediction}


def evaluate_choice(choice: dict, baseline_cost: float, cost_weight: float) -> dict:
    record = choice["record"]
    if record.checker_verdict is None:
        raise LearningError("simulation_assessment_missing")
    cost = observed_cost(record) * choice["copies"]
    passed = int(record.checker_verdict == "PASS")
    return {"modelId": record.features.model_id, "calls": choice["copies"],
            "costUsd": cost, "checkerPassed": bool(passed), "mode": choice["mode"],
            "utility": preference_utility(cost, passed, baseline_cost, cost_weight)}


def trace_findings(choice: dict) -> list[str]:
    """Known one-step/no-retry sandbox contract; not a general duplication classifier."""
    return ["redundant_dispatch", "cost_above_single_call_baseline"] if choice["copies"] > 1 else []


def summarize(outcomes: list[dict]) -> dict:
    return {"tasks": len(outcomes), "calls": sum(row["calls"] for row in outcomes),
            "costUsd": sum(row["costUsd"] for row in outcomes),
            "checkerPassedTasks": sum(row["checkerPassed"] for row in outcomes),
            "checkerPassRate": sum(row["checkerPassed"] for row in outcomes) / len(outcomes),
            "meanUtility": sum(row["utility"] for row in outcomes) / len(outcomes),
            "selectedModels": dict(Counter(row["modelId"] for row in outcomes))}


def ema_stress_checks(database: Path) -> dict:
    """Exercise the actual persistent learner with bad, replayed, and ambiguous feedback."""
    learner = QualityLearner(database)
    key = {"modelId": "synthetic-original-model", "modelVersion": "stress-v1", "stepType": "research"}
    try:
        learner.seed(Seed(command="seed", score=4.0, **key))
        failure = Feedback(command="observe", eventId="stress-fail", runId="stress-run",
                           attemptId="stress-original-attempt", sourceId="synthetic-checker",
                           sourceVersion="fixture-v1", signal="check_fail", **key)
        first = learner.observe(failure)
        duplicate = learner.observe(failure)
        unknown = learner.observe(Feedback(
            command="observe", eventId="stress-unknown-write", runId="stress-run",
            attemptId="stress-write-attempt", sourceId="synthetic-adapter", sourceVersion="fixture-v1",
            signal="operational_error", failureCategory="unknown_outcome", **key,
        ))
        final = learner.get_quality(Get(command="get", **key))
        return {"afterSuppliedFailure": first["quality"]["score"],
                "replayIgnored": duplicate["duplicate"] and not duplicate["applied"],
                "unknownWriteDidNotChangeQuality": not unknown["applied"] and final["score"] == first["quality"]["score"],
                "qualitySampleCount": final["sampleCount"]}
    finally:
        learner.close()


def run_benchmark(output_dir: str | Path, training_groups: int = 32, evaluation_groups: int = 16) -> dict:
    """Train on simulated alternatives, then compare policies on untouched task groups."""
    if training_groups < 8 or evaluation_groups < 1 or training_groups + evaluation_groups > 1000:
        raise LearningError("invalid_stress_group_counts")
    records = make_synthetic_records(training_groups + evaluation_groups)
    train_group_ids = {f"synthetic-project-{i}" for i in range(training_groups)}
    training = [record for record in records if record.task_group_id in train_group_ids]
    evaluation = [record for record in records if record.task_group_id not in train_group_ids]
    destination = Path(output_dir)
    destination.mkdir(parents=True, exist_ok=False, mode=0o700)
    manifest = train(training, destination / "models", allow_synthetic=True)
    predictor = LocalPredictor(destination / "models")
    tasks = {}
    for record in evaluation:
        # Generator IDs end with model index; all candidates share group/variant prefix.
        task_id = record.record_id.rsplit("-", 1)[0]
        tasks.setdefault(task_id, []).append(record)
    profile_results, details = [], []
    for name, cost_weight in PROFILES:
        worst_results, deduplicated_results, price_results, assisted_results, regrets = [], [], [], [], []
        for task_id, candidates in tasks.items():
            worst = worst_case_choice(candidates)
            deduplicated = {**worst, "copies": 1, "mode": "rule_only_deduplication"}
            price_only = {"record": min(candidates, key=lambda r: PRICES[r.features.model_id][1]),
                          "copies": 1, "mode": "price_only_no_ml"}
            assisted = assisted_choice(candidates, predictor, cost_weight)
            baseline = observed_cost(worst["record"])
            bad_result = evaluate_choice(worst, baseline, cost_weight)
            rule_result = evaluate_choice(deduplicated, baseline, cost_weight)
            price_result = evaluate_choice(price_only, baseline, cost_weight)
            ml_result = evaluate_choice(assisted, baseline, cost_weight)
            oracle = max(evaluate_choice({"record": r, "copies": 1, "mode": "oracle"}, baseline, cost_weight)["utility"] for r in candidates)
            worst_results.append(bad_result)
            deduplicated_results.append(rule_result)
            price_results.append(price_result)
            assisted_results.append(ml_result)
            regrets.append(oracle - ml_result["utility"])
            details.append({"profile": name, "taskId": task_id, "taskGroupId": candidates[0].task_group_id,
                            "worst": bad_result, "deduplicated": rule_result,
                            "priceOnly": price_result, "assisted": ml_result,
                            "findings": trace_findings(worst), "findingSource": "sandbox_trace_rule",
                            "oracleUtilityWithinCandidateSet": oracle})
        worst_summary, rule_summary, price_summary, ml_summary = map(
            summarize, [worst_results, deduplicated_results, price_results, assisted_results],
        )
        profile_results.append({
            "profile": name, "costWeight": cost_weight, "qualityWeight": 1 - cost_weight,
            "worst": worst_summary, "deduplicated": rule_summary,
            "priceOnly": price_summary, "assisted": ml_summary,
            "savingsVsWorst": 1 - ml_summary["costUsd"] / worst_summary["costUsd"],
            "savingsVsRuleOnly": 1 - ml_summary["costUsd"] / rule_summary["costUsd"],
            "utilityDeltaVsWorst": ml_summary["meanUtility"] - worst_summary["meanUtility"],
            "utilityDeltaVsRuleOnly": ml_summary["meanUtility"] - rule_summary["meanUtility"],
            "utilityDeltaVsPriceOnly": ml_summary["meanUtility"] - price_summary["meanUtility"],
            "meanOracleUtilityGap": sum(regrets) / len(regrets),
            "fallbackTasks": sum(row["mode"] == "fallback_to_placeholder" for row in assisted_results),
        })

    sample = evaluation[0]
    probes = {}
    for name, change in [("unseenModelVersion", {"modelVersion": "unseen"}),
                         ("outOfRangeContext", {"contextChars": 1000000})]:
        payload = prediction_request(sample).model_dump(by_alias=True)
        payload["features"].update(change)
        if "modelVersion" in change:
            payload["pricing"]["modelVersion"] = change["modelVersion"]
        probes[name] = predictor.predict(PredictionRequest.model_validate(payload))
    report = {
        "synthetic": True, "routingEligible": False, "actualApiCalls": 0,
        "scope": "simulated_execution_calls_only", "trainingGroups": training_groups,
        "externalEvaluationGroups": sorted({r.task_group_id for r in evaluation}),
        "trainingGroupIds": sorted({r.task_group_id for r in training}),
        "evaluationTasks": len(tasks),
        "evaluationUsesTrainingGroups": bool({r.task_group_id for r in training} & {r.task_group_id for r in evaluation}),
        "internalTrainingMetrics": manifest["metrics"], "profiles": profile_results,
        "emaChecks": ema_stress_checks(destination / "quality.sqlite3"), "fallbackProbes": probes,
        "limitations": [
            "Invented rates/outcomes; no real performance or causal repair claim.",
            "New group IDs use the same synthetic templates, not out-of-distribution tasks.",
            "Training includes simulated alternatives; bad-router-only logs would not reveal them.",
            "Checker PASS/FAIL is a binary adequacy proxy, not the router's 1–5 quality score.",
            "This placeholder does not reproduce Sharvesh's bars, waves, cascade, or whole-run overhead.",
            "Deduplication is an explicit rule-based intervention, not a learned code rewrite.",
            "Price-only and deduplication controls distinguish basic rule savings from ML-assisted selection.",
        ],
    }
    for name, value in [("report.json", report), ("decisions.json", details)]:
        path = destination / name
        path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n")
        path.chmod(0o600)
    lines = ["# Synthetic worst-case router experiment", "", "No real API calls; invented rates and outcomes. Not a production benchmark.", "",
             "| Profile | Worst cost | Rule-only cost | Price-only cost | ML-assisted cost | Worst PASS | Price-only PASS | Assisted PASS | Utility change vs rule-only | Utility change vs price-only |",
             "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for row in profile_results:
        lines.append(f"| {row['profile']} | ${row['worst']['costUsd']:.6f} | ${row['deduplicated']['costUsd']:.6f} | ${row['priceOnly']['costUsd']:.6f} | ${row['assisted']['costUsd']:.6f} | {row['worst']['checkerPassRate']:.1%} | {row['priceOnly']['checkerPassRate']:.1%} | {row['assisted']['checkerPassRate']:.1%} | {row['utilityDeltaVsRuleOnly']:+.4f} | {row['utilityDeltaVsPriceOnly']:+.4f} |")
    lines += ["", *[f"- {limitation}" for limitation in report["limitations"]]]
    path = destination / "report.md"
    path.write_text("\n".join(lines) + "\n")
    path.chmod(0o600)
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Run a synthetic deliberately wasteful router experiment")
    parser.add_argument("--output", required=True)
    parser.add_argument("--training-groups", type=int, default=32)
    parser.add_argument("--evaluation-groups", type=int, default=16)
    arguments = parser.parse_args()
    try:
        result = run_benchmark(arguments.output, arguments.training_groups, arguments.evaluation_groups)
    except LearningError as error:
        code = str(error)
    except FileExistsError:
        code = "output_exists"
    except OSError:
        code = "local_file_error"
    else:
        print(json.dumps({"ok": True, "result": result}, allow_nan=False))
        return 0
    print(json.dumps({"ok": False, "error": code}))
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
