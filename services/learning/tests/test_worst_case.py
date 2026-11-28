import json
from pathlib import Path
import tempfile
import unittest

from quorum_learning.learner import LearningError
from quorum_learning.predictor import LocalPredictor
from quorum_learning.records import ExecutionRecord
from quorum_learning.synthetic import make_synthetic_records
from quorum_learning.worst_case import (
    assisted_choice, preference_utility, run_benchmark, worst_case_choice,
)


class WorstCaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.output = Path(cls.temporary.name) / "experiment"
        cls.report = run_benchmark(cls.output)

    @classmethod
    def tearDownClass(cls):
        cls.temporary.cleanup()

    def test_bad_router_repeats_three_times_and_rules_isolate_that_saving(self):
        for profile in self.report["profiles"]:
            self.assertEqual(profile["worst"]["calls"], 96)
            self.assertEqual(profile["deduplicated"]["calls"], 32)
            self.assertAlmostEqual(profile["worst"]["costUsd"], 3 * profile["deduplicated"]["costUsd"])
            self.assertEqual(profile["worst"]["checkerPassRate"], profile["deduplicated"]["checkerPassRate"])
            self.assertEqual(profile["priceOnly"]["calls"], 32)
            self.assertIn("utilityDeltaVsPriceOnly", profile)
        details = json.loads((self.output / "decisions.json").read_text())
        self.assertTrue(all(row["findingSource"] == "sandbox_trace_rule" for row in details))
        self.assertTrue(all("redundant_dispatch" in row["findings"] for row in details))

    def test_external_evaluation_is_separate_and_results_stay_synthetic(self):
        self.assertFalse(set(self.report["trainingGroupIds"]) & set(self.report["externalEvaluationGroups"]))
        self.assertEqual(len(self.report["trainingGroupIds"]), 32)
        self.assertEqual(len(self.report["externalEvaluationGroups"]), 16)
        self.assertEqual(self.report["evaluationTasks"], 32)
        self.assertTrue(self.report["synthetic"])
        self.assertFalse(self.report["routingEligible"])
        self.assertEqual(self.report["actualApiCalls"], 0)
        self.assertEqual(self.output.stat().st_mode & 0o777, 0o700)
        self.assertEqual((self.output / "report.json").stat().st_mode & 0o777, 0o600)

    def test_profiles_change_choices_and_observed_quality_is_not_hidden(self):
        profiles = {row["profile"]: row for row in self.report["profiles"]}
        cheap = profiles["cost-90-quality-10"]["assisted"]
        quality = profiles["cost-10-quality-90"]["assisted"]
        self.assertNotEqual(cheap["selectedModels"], quality["selectedModels"])
        self.assertLess(cheap["costUsd"], quality["costUsd"])
        # Verify the report exposes losses; do not assert the ML always improves utility.
        self.assertLess(cheap["checkerPassedTasks"], quality["checkerPassedTasks"])
        for row in profiles.values():
            self.assertIn("utilityDeltaVsRuleOnly", row)
            self.assertGreaterEqual(row["meanOracleUtilityGap"], -1e-12)

    def test_selection_cannot_read_simulated_future_outcomes(self):
        candidates = make_synthetic_records()[0:3]
        predictor = LocalPredictor(self.output / "models")
        before = assisted_choice(candidates, predictor, 0.9)
        altered = []
        for record in candidates:
            payload = record.model_dump(by_alias=True)
            payload.update(actualInputTokens=999999, actualOutputTokens=999999,
                           checkerVerdict="FAIL" if record.checker_verdict == "PASS" else "PASS")
            altered.append(ExecutionRecord.model_validate(payload))
        after = assisted_choice(altered, predictor, 0.9)
        self.assertEqual(before["record"].record_id, after["record"].record_id)
        self.assertEqual(before["prediction"], after["prediction"])
        self.assertEqual(worst_case_choice(candidates)["record"].record_id,
                         worst_case_choice(altered)["record"].record_id)

    def test_ema_and_fallback_probes_exercise_real_learner(self):
        checks = self.report["emaChecks"]
        self.assertEqual(checks["afterSuppliedFailure"], 3.6)
        self.assertTrue(checks["replayIgnored"])
        self.assertTrue(checks["unknownWriteDidNotChangeQuality"])
        self.assertEqual(checks["qualitySampleCount"], 1)
        for result in self.report["fallbackProbes"].values():
            self.assertEqual(result["status"], "fallback")
            self.assertNotIn("expectedCostUsd", result)

    def test_utility_handles_weight_extremes_without_quality_score_conversion(self):
        self.assertEqual(preference_utility(1, 0, 10, 1), 0.9)
        self.assertEqual(preference_utility(1, 0, 10, 0), 0)
        self.assertAlmostEqual(preference_utility(30, 1, 10, 0.9), -1.7)
        with self.assertRaisesRegex(LearningError, "invalid_simulation_objective"):
            preference_utility(1, 1, 0, 0.9)
        with self.assertRaisesRegex(LearningError, "invalid_stress_group_counts"):
            run_benchmark(self.output / "invalid", evaluation_groups=0)


if __name__ == "__main__":
    unittest.main()
