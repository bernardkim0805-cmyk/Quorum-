"""Offline candidate predictors; routing and promotion stay with the router."""

import hashlib
import json
from pathlib import Path

import joblib
import numpy as np
import sklearn
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier, DummyRegressor
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.metrics import accuracy_score, brier_score_loss, mean_absolute_error
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from .learner import LearningError
from .records import CandidateFeatures, ExecutionRecord, PredictionRequest

FEATURE_NAMES = ["modelId", "modelVersion", "taskFamily", "stepType", "difficulty",
                 "contextChars", "dependencyCount", "requestedOutputTokens"]
SEED = 42


def feature_rows(features: list[CandidateFeatures]) -> list[list]:
    """Whitelist pre-dispatch inputs; realized outcomes and IDs cannot leak in."""
    return [[f.model_dump(by_alias=True)[name] for name in FEATURE_NAMES] for f in features]


def make_pipeline(estimator) -> Pipeline:
    preprocessing = ColumnTransformer([
        ("categories", OneHotEncoder(handle_unknown="ignore", sparse_output=False), list(range(4))),
        ("numbers", "passthrough", list(range(4, len(FEATURE_NAMES)))),
    ])
    return Pipeline([("features", preprocessing), ("estimator", estimator)])


def read_records(path: str | Path) -> list[ExecutionRecord]:
    records, record_ids, attempt_ids, run_groups = [], set(), set(), {}
    with Path(path).open("rb") as stream:
        while line := stream.readline(65537):
            if len(line) > 65536 or len(records) >= 100000:
                raise LearningError("dataset_limit_exceeded")
            record = ExecutionRecord.model_validate_json(line)
            if record.record_id in record_ids or record.attempt_id in attempt_ids:
                raise LearningError("duplicate_execution")
            if record.run_id in run_groups and run_groups[record.run_id] != record.task_group_id:
                raise LearningError("inconsistent_task_group")
            record_ids.add(record.record_id)
            attempt_ids.add(record.attempt_id)
            run_groups[record.run_id] = record.task_group_id
            records.append(record)
    return records


def training_support(records: list[ExecutionRecord]) -> dict:
    rows = feature_rows([r.features for r in records])
    return {
        "categories": [sorted({row[i] for row in rows}) for i in range(4)],
        "modelStepKeys": sorted({(row[0], row[1], row[3]) for row in rows}),
        "ranges": [[min(row[i] for row in rows), max(row[i] for row in rows)]
                   for i in range(4, len(FEATURE_NAMES))],
    }


def unsupported_reason(features: CandidateFeatures, support: dict) -> str | None:
    row = feature_rows([features])[0]
    if any(row[i] not in values for i, values in enumerate(support["categories"])):
        return "unknown_category"
    if [row[0], row[1], row[3]] not in [list(key) for key in support["modelStepKeys"]]:
        return "unseen_model_step"
    if any(not low <= value <= high for value, (low, high) in zip(row[4:], support["ranges"])):
        return "outside_training_range"
    return None


def pass_probabilities(model, rows: list[list]) -> np.ndarray:
    classes = list(model.classes_)
    return model.predict_proba(rows)[:, classes.index(1)]


def train(records: list[ExecutionRecord], artifact_dir: str | Path, *, allow_synthetic: bool = False) -> dict:
    """Fit against grouped held-out tasks and save a local, advisory artifact."""
    if not records:
        raise LearningError("insufficient_data")
    origins = {r.synthetic for r in records}
    if len(origins) != 1:
        raise LearningError("mixed_data_origins")
    synthetic = True in origins
    if synthetic and not allow_synthetic:
        raise LearningError("synthetic_data_requires_opt_in")
    if len({r.record_id for r in records}) != len(records) or len({r.attempt_id for r in records}) != len(records):
        raise LearningError("duplicate_execution")
    run_groups = {}
    for record in records:
        if record.run_id in run_groups and run_groups[record.run_id] != record.task_group_id:
            raise LearningError("inconsistent_task_group")
        run_groups[record.run_id] = record.task_group_id
    groups = [r.task_group_id for r in records]
    if len(set(groups)) < 8:
        raise LearningError("insufficient_task_groups")
    train_indexes, test_indexes = next(GroupShuffleSplit(n_splits=1, test_size=0.25, random_state=SEED).split(records, groups=groups))
    partitions = [[records[i] for i in indexes] for indexes in [train_indexes, test_indexes]]
    # Transport success is distinct from a supplied PASS/FAIL assessment.
    quality_sets = [[r for r in part if r.outcome == "succeeded" and r.checker_verdict is not None] for part in partitions]
    token_sets = [[r for r in part if r.outcome == "succeeded" and r.usage_complete] for part in partitions]
    if min(len(quality_sets[0]), len(token_sets[0])) < 8 or not quality_sets[1] or not token_sets[1]:
        raise LearningError("insufficient_labeled_data")
    if {r.checker_verdict for r in quality_sets[0]} != {"PASS", "FAIL"}:
        raise LearningError("both_training_classes_required")
    assessment_sources = {(r.checker_id, r.checker_version) for part in quality_sets for r in part}
    if len(assessment_sources) != 1:
        raise LearningError("incompatible_assessment_sources")

    quality_model = make_pipeline(RandomForestClassifier(
        n_estimators=64, max_depth=8, min_samples_leaf=2, random_state=SEED, n_jobs=1,
    ))
    token_model = make_pipeline(RandomForestRegressor(
        n_estimators=64, max_depth=8, min_samples_leaf=2, random_state=SEED, n_jobs=1,
    ))
    qx = [feature_rows([r.features for r in part]) for part in quality_sets]
    tx = [feature_rows([r.features for r in part]) for part in token_sets]
    qy = [np.array([int(r.checker_verdict == "PASS") for r in part]) for part in quality_sets]
    ty = [np.array([[r.actual_input_tokens, r.actual_output_tokens] for r in part]) for part in token_sets]
    quality_model.fit(qx[0], qy[0])
    token_model.fit(tx[0], ty[0])
    prior = DummyClassifier(strategy="prior").fit(qx[0], qy[0])
    mean_tokens = DummyRegressor(strategy="mean").fit(tx[0], ty[0])
    probabilities = pass_probabilities(quality_model, qx[1])
    token_errors = mean_absolute_error(ty[1], token_model.predict(tx[1]), multioutput="raw_values")
    baseline_errors = mean_absolute_error(ty[1], mean_tokens.predict(tx[1]), multioutput="raw_values")
    supports = {"quality": training_support(quality_sets[0]), "tokens": training_support(token_sets[0])}
    metrics = {
        "quality": {
            "testRows": len(qy[1]), "brierLoss": float(brier_score_loss(qy[1], probabilities)),
            "priorBrierLoss": float(brier_score_loss(qy[1], pass_probabilities(prior, qx[1]))),
            "accuracyAtHalf": float(accuracy_score(qy[1], probabilities >= 0.5)),
            "supportedTestRows": sum(unsupported_reason(r.features, supports["quality"]) is None for r in quality_sets[1]),
        },
        "tokens": {
            "testRows": len(ty[1]), "inputMAE": float(token_errors[0]), "outputMAE": float(token_errors[1]),
            "meanBaselineInputMAE": float(baseline_errors[0]), "meanBaselineOutputMAE": float(baseline_errors[1]),
            "supportedTestRows": sum(unsupported_reason(r.features, supports["tokens"]) is None for r in token_sets[1]),
        },
    }
    dataset_hash = hashlib.sha256("\n".join(r.model_dump_json(by_alias=True) for r in records).encode()).hexdigest()
    manifest = {
        "artifactFormatVersion": 1, "sklearnVersion": sklearn.__version__, "randomSeed": SEED,
        "datasetHash": dataset_hash, "trainedOnSynthetic": synthetic, "routingEligible": False,
        "featureNames": FEATURE_NAMES, "recordCount": len(records),
        "trainGroups": sorted({r.task_group_id for r in partitions[0]}),
        "testGroups": sorted({r.task_group_id for r in partitions[1]}),
        "qualityTrainingRows": len(quality_sets[0]), "tokenTrainingRows": len(token_sets[0]),
        "excludedOperationalRows": sum(r.outcome != "succeeded" for r in records),
        "missingAssessmentRows": sum(r.outcome == "succeeded" and r.checker_verdict is None for r in records),
        "incompleteUsageRows": sum(r.outcome == "succeeded" and not r.usage_complete for r in records),
        "metrics": metrics, "supports": supports,
        "probabilityCalibration": "not_calibrated", "trainingMode": "batch",
        "assessmentSource": list(next(iter(assessment_sources))),
    }
    destination = Path(artifact_dir)
    destination.mkdir(parents=True, exist_ok=False, mode=0o700)
    model_file = destination / "models.joblib"
    joblib.dump({"quality": quality_model, "tokens": token_model}, model_file)
    model_file.chmod(0o600)
    manifest["modelFileHash"] = hashlib.sha256(model_file.read_bytes()).hexdigest()
    metadata = destination / "manifest.json"
    metadata.write_text(json.dumps(manifest, indent=2, allow_nan=False) + "\n")
    metadata.chmod(0o600)
    return manifest


class LocalPredictor:
    def __init__(self, artifact_dir: str | Path):
        """Load only a trusted local training artifact, with version/hash checks."""
        source = Path(artifact_dir)
        self.manifest = json.loads((source / "manifest.json").read_text())
        if (self.manifest.get("artifactFormatVersion") != 1 or
                self.manifest.get("sklearnVersion") != sklearn.__version__ or
                self.manifest.get("featureNames") != FEATURE_NAMES):
            raise LearningError("artifact_incompatible")
        model_file = source / "models.joblib"
        if hashlib.sha256(model_file.read_bytes()).hexdigest() != self.manifest.get("modelFileHash"):
            raise LearningError("artifact_corrupted")
        self.models = joblib.load(model_file)

    def predict(self, request: PredictionRequest) -> dict:
        """Predict one attempt; never convert PASS probability into a quality rating."""
        for target, support in self.manifest["supports"].items():
            reason = unsupported_reason(request.features, support)
            if reason is not None:
                return {"status": "fallback", "reason": reason, "target": target,
                        "routingEligible": False, "fallback": "existing_router_ema"}
        rows = feature_rows([request.features])
        probability = float(pass_probabilities(self.models["quality"], rows)[0])
        input_tokens, output_tokens = [float(value) for value in self.models["tokens"].predict(rows)[0]]
        pricing = request.pricing
        cost = (input_tokens * pricing.input_usd_per_million + output_tokens * pricing.output_usd_per_million) / 1000000
        return {
            "status": "smoke_only" if self.manifest["trainedOnSynthetic"] else "offline_candidate",
            "routingEligible": False, "trainedOnSynthetic": self.manifest["trainedOnSynthetic"],
            "estimatedPassProbability": probability, "probabilityCalibration": "not_calibrated",
            "qualityScore1to5": None, "expectedInputTokens": input_tokens,
            "expectedOutputTokens": output_tokens, "expectedCostUsd": cost,
            "pricingVersion": pricing.pricing_version, "scope": "single_attempt",
            "modelFileHash": self.manifest["modelFileHash"],
            "assessmentSource": self.manifest["assessmentSource"],
        }
