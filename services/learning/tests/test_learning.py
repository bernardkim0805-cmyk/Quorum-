from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from quorum_learning.__main__ import execute
from quorum_learning.learner import LearningError, QualityLearner
from quorum_learning.models import Feedback, Get, Seed


class LearningTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.database = Path(self.temporary.name) / "private" / "quality.sqlite3"
        self.learner = QualityLearner(self.database)
        self.key = {"modelId": "fixture-model", "modelVersion": "v1", "stepType": "research"}
        self.learner.seed(Seed(command="seed", score=4.0, **self.key))

    def tearDown(self):
        self.learner.close()
        self.temporary.cleanup()

    def feedback(self, **changes):
        values = {
            "command": "observe", **self.key, "eventId": "event-1", "runId": "run-1",
            "attemptId": "original-attempt", "sourceId": "checker", "sourceVersion": "v1",
            "signal": "check_fail",
        }
        return Feedback(**(values | changes))

    def test_failure_persists_and_reseeding_cannot_erase_learning(self):
        result = self.learner.observe(self.feedback())
        self.assertEqual(result["quality"]["score"], 3.6)
        self.assertEqual(result["quality"]["sampleCount"], 1)
        self.learner.close()
        self.learner = QualityLearner(self.database)
        self.assertEqual(self.learner.seed(Seed(command="seed", score=4.0, **self.key))["score"], 3.6)
        with self.assertRaisesRegex(LearningError, "seed_conflict"):
            self.learner.seed(Seed(command="seed", score=5.0, **self.key))
        self.assertEqual(self.database.stat().st_mode & 0o777, 0o600)

    def test_feedback_isolated_by_model_version_and_step_type(self):
        for change in [{"modelVersion": "v2"}, {"stepType": "code"}, {"modelId": "other"}]:
            self.learner.seed(Seed(command="seed", score=4.0, **(self.key | change)))
        self.learner.observe(self.feedback())
        self.learner.observe(self.feedback(eventId="event-2", attemptId="attempt-2", signal="check_pass"))
        self.assertEqual(self.learner.get_quality(Get(command="get", **self.key))["score"], 3.68)
        for change in [{"modelVersion": "v2"}, {"stepType": "code"}, {"modelId": "other"}]:
            score = self.learner.get_quality(Get(command="get", **(self.key | change)))
            self.assertEqual((score["score"], score["sampleCount"]), (4.0, 0))

    def test_event_replays_are_idempotent_and_conflicts_roll_back(self):
        feedback = self.feedback()
        original = self.learner.observe(feedback)
        replay = self.learner.observe(feedback)
        self.assertTrue(replay["duplicate"])
        self.assertFalse(replay["applied"])
        self.assertEqual(replay["quality"], original["quality"])
        with self.assertRaisesRegex(LearningError, "event_conflict"):
            self.learner.observe(self.feedback(signal="check_pass"))
        self.assertEqual(self.learner.get_quality(Get(command="get", **self.key))["sampleCount"], 1)

    def test_same_attempt_cannot_be_graded_twice_even_with_new_event_id(self):
        self.learner.observe(self.feedback())
        with self.assertRaisesRegex(LearningError, "attempt_already_assessed"):
            self.learner.observe(self.feedback(eventId="event-2", signal="step_score", observedScore=5.0))
        self.assertEqual(self.learner.get_quality(Get(command="get", **self.key))["score"], 3.6)

    def test_operational_errors_never_lower_quality(self):
        for index, category in enumerate(["timeout", "network", "unknown_outcome", "rate_limited"]):
            result = self.learner.observe(self.feedback(
                eventId=f"error-{index}", signal="operational_error", failureCategory=category,
            ))
            self.assertFalse(result["applied"])
            self.assertEqual(result["reason"], "operational_only")
        quality = self.learner.get_quality(Get(command="get", **self.key))
        self.assertEqual((quality["score"], quality["sampleCount"]), (4.0, 0))

    def test_strict_validation_rejects_ambiguous_untrusted_and_run_level_feedback(self):
        valid = self.feedback().model_dump(by_alias=True)
        invalid = [
            valid | {"signal": "run_score"},
            valid | {"signal": "step_score"},
            valid | {"observedScore": 3.0},
            valid | {"failureCategory": "timeout"},
            valid | {"signal": "operational_error"},
            valid | {"signal": "step_score", "observedScore": "4"},
            valid | {"signal": "step_score", "observedScore": True},
            valid | {"signal": "step_score", "observedScore": float("nan")},
            valid | {"signal": "step_score", "observedScore": 6.0},
            valid | {"stepType": "unknown"},
            valid | {"apiKey": "PRIVATE_CANARY_VALUE"},
        ]
        for payload in invalid:
            with self.subTest(payload=payload):
                response = execute(self.learner, json.dumps(payload))
                self.assertEqual(response, {"ok": False, "error": "invalid_request"})
                self.assertNotIn("PRIVATE_CANARY_VALUE", json.dumps(response))
        self.assertEqual(self.learner.get_quality(Get(command="get", **self.key))["sampleCount"], 0)

    def test_unknown_scores_are_explicit_and_unknown_feedback_does_not_create_priors(self):
        key = self.key | {"modelVersion": "unseeded"}
        self.assertIsNone(self.learner.get_quality(Get(command="get", **key)))
        with self.assertRaisesRegex(LearningError, "score_not_seeded"):
            self.learner.observe(self.feedback(modelVersion="unseeded"))

    def test_explicit_step_scores_stay_bounded_and_snapshot_has_stable_version(self):
        for i, score in enumerate([1.0, 5.0] * 10):
            result = self.learner.observe(self.feedback(
                eventId=f"rating-{i}", attemptId=f"attempt-{i}", signal="step_score", observedScore=score,
            ))
            self.assertTrue(1 <= result["quality"]["score"] <= 5)
        snapshot = self.learner.snapshot()
        self.assertEqual(snapshot, self.learner.snapshot())
        self.assertEqual(snapshot["scores"][0]["sampleCount"], 20)
        self.assertEqual(snapshot["scores"][0]["scoreVersion"], 20)

    def test_concurrent_writers_do_not_lose_updates(self):
        def observe_in_process_connection(index):
            learner = QualityLearner(self.database)
            try:
                return learner.observe(self.feedback(eventId=f"parallel-{index}", attemptId=f"attempt-{index}"))
            finally:
                learner.close()
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(observe_in_process_connection, [1, 2]))
        self.assertTrue(all(r["applied"] for r in results))
        quality = self.learner.get_quality(Get(command="get", **self.key))
        self.assertEqual((quality["score"], quality["sampleCount"]), (3.28, 2))

    def test_json_lines_bridge_recovers_after_invalid_input_and_persists(self):
        sample = Path(__file__).parent.parent / "examples" / "feedback.jsonl"
        database = Path(self.temporary.name) / "cli.sqlite3"
        result = subprocess.run(
            [sys.executable, "-m", "quorum_learning", "--db", str(database)],
            input='{"command":"seed","apiKey":"PRIVATE_CANARY_VALUE"}\n' + sample.read_text(),
            text=True, capture_output=True, check=True,
        )
        responses = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual(len(responses), 5)
        self.assertFalse(responses[0]["ok"])
        self.assertTrue(all(r["ok"] for r in responses[1:]))
        self.assertEqual(responses[3]["result"]["score"], 3.6)
        self.assertNotIn("PRIVATE_CANARY_VALUE", result.stdout + result.stderr)
        reopened = QualityLearner(database)
        try:
            self.assertEqual(reopened.snapshot()["scores"][0]["score"], 3.6)
        finally:
            reopened.close()


if __name__ == "__main__":
    unittest.main()
