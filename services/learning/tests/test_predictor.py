import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

from pydantic import ValidationError

from quorum_learning.learner import LearningError
from quorum_learning.predictor import FEATURE_NAMES, LocalPredictor, read_records, train
from quorum_learning.records import ExecutionRecord, PredictionRequest
from quorum_learning.synthetic import make_synthetic_records


class PredictorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.root = Path(cls.temporary.name)
        cls.records = make_synthetic_records()
        cls.artifacts = cls.root / "artifacts"
        cls.manifest = train(cls.records, cls.artifacts, allow_synthetic=True)
        cls.predictor = LocalPredictor(cls.artifacts)

    @classmethod
    def tearDownClass(cls):
        cls.temporary.cleanup()

    def request(self, **feature_changes):
        features = self.records[0].features.model_dump(by_alias=True) | feature_changes
        return PredictionRequest.model_validate({
            "features": features,
            "pricing": {
                "modelId": features["modelId"], "modelVersion": features["modelVersion"],
                "pricingVersion": "synthetic-price-v1", "inputUsdPerMillion": 1.0,
                "outputUsdPerMillion": 2.0,
            },
        })

    def test_training_groups_disjoint_and_outcomes_are_not_features(self):
        self.assertFalse(set(self.manifest["trainGroups"]) & set(self.manifest["testGroups"]))
        self.assertEqual(len(self.manifest["trainGroups"]) + len(self.manifest["testGroups"]), 24)
        self.assertEqual(self.manifest["recordCount"], 144)
        self.assertEqual(self.manifest["featureNames"], FEATURE_NAMES)
        for field in ["actualInputTokens", "actualOutputTokens", "checkerVerdict", "runId", "taskGroupId"]:
            self.assertNotIn(field, FEATURE_NAMES)
        self.assertGreater(self.manifest["metrics"]["quality"]["testRows"], 0)
        self.assertIn("priorBrierLoss", self.manifest["metrics"]["quality"])
        self.assertIn("meanBaselineOutputMAE", self.manifest["metrics"]["tokens"])

    def test_synthetic_prediction_is_advisory_and_cost_uses_rates(self):
        result = self.predictor.predict(self.request())
        self.assertEqual(result["status"], "smoke_only")
        self.assertFalse(result["routingEligible"])
        self.assertIsNone(result["qualityScore1to5"])
        self.assertTrue(0 <= result["estimatedPassProbability"] <= 1)
        self.assertEqual(result["probabilityCalibration"], "not_calibrated")
        expected = (result["expectedInputTokens"] + 2 * result["expectedOutputTokens"]) / 1000000
        self.assertAlmostEqual(result["expectedCostUsd"], expected)
        payload = self.request().model_dump(by_alias=True)
        payload["pricing"].update(inputUsdPerMillion=2.0, outputUsdPerMillion=4.0)
        changed = self.predictor.predict(PredictionRequest.model_validate(payload))
        self.assertAlmostEqual(changed["expectedCostUsd"], 2 * result["expectedCostUsd"])
        self.assertEqual(changed["expectedInputTokens"], result["expectedInputTokens"])
        self.assertEqual(result, LocalPredictor(self.artifacts).predict(self.request()))

    def test_unknown_model_version_family_or_scale_falls_back(self):
        changes = [
            {"modelVersion": "unseen-version"}, {"modelId": "unseen-model"},
            {"taskFamily": "unseen-family"}, {"contextChars": 1000000},
            {"stepType": "check"},
        ]
        for change in changes:
            with self.subTest(change=change):
                result = self.predictor.predict(self.request(**change))
                self.assertEqual(result["status"], "fallback")
                self.assertFalse(result["routingEligible"])
                self.assertNotIn("expectedCostUsd", result)

    def test_synthetic_training_requires_opt_in_and_mixed_origins_are_rejected(self):
        with self.assertRaisesRegex(LearningError, "synthetic_data_requires_opt_in"):
            train(self.records, self.root / "should-not-exist")
        mixed = [ExecutionRecord.model_validate(self.records[0].model_dump(by_alias=True) | {"synthetic": False}), *self.records[1:]]
        with self.assertRaisesRegex(LearningError, "mixed_data_origins"):
            train(mixed, self.root / "mixed", allow_synthetic=True)
        self.assertFalse((self.root / "should-not-exist").exists())

    def test_sparse_or_single_class_labels_fail_without_creating_model(self):
        with self.assertRaisesRegex(LearningError, "insufficient_task_groups"):
            train(self.records[:12], self.root / "sparse", allow_synthetic=True)
        passing = [ExecutionRecord.model_validate(r.model_dump(by_alias=True) | {"checkerVerdict": "PASS"}) for r in self.records]
        with self.assertRaisesRegex(LearningError, "both_training_classes_required"):
            train(passing, self.root / "one-class", allow_synthetic=True)
        unknown = [ExecutionRecord.model_validate(r.model_dump(by_alias=True) | {"checkerVerdict": None, "checkerId": None, "checkerVersion": None}) for r in self.records]
        with self.assertRaisesRegex(LearningError, "insufficient_labeled_data"):
            train(unknown, self.root / "unknown", allow_synthetic=True)

    def test_outcomes_and_assessment_provenance_are_validated(self):
        record = self.records[0].model_dump(by_alias=True)
        for change in [
            {"outcome": "unknown_outcome"}, {"checkerId": None},
            {"usageComplete": False}, {"actualInputTokens": None},
        ]:
            with self.subTest(change=change), self.assertRaises(ValidationError):
                ExecutionRecord.model_validate(record | change)
        request = self.request().model_dump(by_alias=True)
        request["pricing"]["modelVersion"] = "wrong-version"
        with self.assertRaises(ValidationError):
            PredictionRequest.model_validate(request)
        changed = list(self.records)
        changed[0] = ExecutionRecord.model_validate(record | {"checkerVersion": "different"})
        with self.assertRaisesRegex(LearningError, "incompatible_assessment_sources"):
            train(changed, self.root / "mixed-assessor", allow_synthetic=True)

    def test_duplicate_attempts_and_inconsistent_grouping_are_rejected(self):
        with self.assertRaisesRegex(LearningError, "duplicate_execution"):
            train([*self.records, self.records[0]], self.root / "duplicates", allow_synthetic=True)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "records.jsonl"
            original = self.records[0].model_dump(by_alias=True)
            second = self.records[1].model_dump(by_alias=True)
            second["runId"] = original["runId"]
            second["taskGroupId"] = "different-lineage"
            path.write_text(json.dumps(original) + "\n" + json.dumps(second) + "\n")
            with self.assertRaisesRegex(LearningError, "inconsistent_task_group"):
                read_records(path)

    def test_model_integrity_check_precedes_deserialization(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "copy"
            shutil.copytree(self.artifacts, target)
            (target / "models.joblib").write_bytes(b"corrupted")
            with self.assertRaisesRegex(LearningError, "artifact_corrupted"):
                LocalPredictor(target)

    def test_failed_or_unknown_operations_and_missing_usage_are_counted_not_zero_filled(self):
        extra = self.records[0].model_dump(by_alias=True) | {
            "recordId": "failed-extra", "attemptId": "failed-extra", "runId": "failed-extra",
            "outcome": "unknown_outcome", "actualInputTokens": None, "actualOutputTokens": None,
            "usageComplete": False, "checkerVerdict": None, "checkerId": None, "checkerVersion": None,
        }
        partial = self.records[1].model_dump(by_alias=True) | {
            "recordId": "partial-extra", "attemptId": "partial-extra", "runId": "partial-extra",
            "actualOutputTokens": None, "usageComplete": False,
        }
        records = [*self.records, ExecutionRecord.model_validate(extra), ExecutionRecord.model_validate(partial)]
        with tempfile.TemporaryDirectory() as folder:
            manifest = train(records, Path(folder) / "artifact", allow_synthetic=True)
        self.assertEqual(manifest["excludedOperationalRows"], 1)
        self.assertEqual(manifest["incompleteUsageRows"], 1)
        self.assertEqual(manifest["recordCount"], 146)

    def test_real_cli_demo_train_and_prediction_and_error_redaction(self):
        with tempfile.TemporaryDirectory() as folder:
            data, artifact = Path(folder) / "demo.jsonl", Path(folder) / "model"
            prefix = [sys.executable, "-m", "quorum_learning.predictor_cli"]
            for arguments in [
                ["demo", "--data", str(data)],
                ["train", "--data", str(data), "--artifacts", str(artifact), "--allow-synthetic"],
            ]:
                result = subprocess.run(prefix + arguments, capture_output=True, text=True, check=True)
                self.assertTrue(json.loads(result.stdout)["ok"])
            result = subprocess.run(prefix + ["predict", "--artifacts", str(artifact)],
                                    input=self.request().model_dump_json(by_alias=True),
                                    capture_output=True, text=True, check=True)
            self.assertEqual(json.loads(result.stdout)["result"]["status"], "smoke_only")
            invalid = self.request().model_dump(by_alias=True) | {"apiKey": "PRIVATE_CANARY_VALUE"}
            error = subprocess.run(prefix + ["predict", "--artifacts", str(artifact)],
                                   input=json.dumps(invalid), capture_output=True, text=True)
            self.assertEqual(error.returncode, 1)
            self.assertEqual(json.loads(error.stdout)["error"], "invalid_request_or_record")
            self.assertNotIn("PRIVATE_CANARY_VALUE", error.stdout + error.stderr)


if __name__ == "__main__":
    unittest.main()
