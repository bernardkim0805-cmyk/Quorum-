"""Invented training records for smoke tests, never real model performance."""

import random

from .learner import LearningError
from .records import ExecutionRecord


def make_synthetic_records(group_count: int = 24) -> list[ExecutionRecord]:
    if not 8 <= group_count <= 1000:
        raise LearningError("invalid_demo_group_count")
    randomizer = random.Random(42)
    tasks = [("beginner-explanation", "write"), ("bug-fix", "code"),
             ("summarization", "summarize"), ("project-planning", "plan")]
    records = []
    for group in range(group_count):
        family, step_type = tasks[group % len(tasks)]
        for variant in range(2):
            context = [400, 2000, 8000, 20000][(group + variant) % 4]
            requested = [300, 1000, 2000][(group + variant) % 3]
            difficulty = group % 3 + 1
            for model_index, strength in enumerate([1.5, 2.5, 3.5]):
                identity = f"synthetic-{group}-{variant}-{model_index}"
                passed = strength - difficulty + 0.4 + randomizer.uniform(-0.65, 0.65) >= 0
                input_tokens = round(context / 4 * (0.9 + model_index * 0.05))
                output_tokens = max(1, round(requested * (0.65 + model_index * 0.2) * randomizer.uniform(0.9, 1.1)))
                records.append(ExecutionRecord.model_validate({
                    "schemaVersion": 1, "recordId": identity, "taskGroupId": f"synthetic-project-{group}",
                    "runId": f"run-{identity}", "attemptId": f"attempt-{identity}", "synthetic": True,
                    "features": {
                        "modelId": f"synthetic-model-{model_index}", "modelVersion": "fixture-v1",
                        "taskFamily": family, "stepType": step_type, "difficulty": difficulty,
                        "contextChars": context, "dependencyCount": (group + variant) % 3,
                        "requestedOutputTokens": requested,
                    },
                    "outcome": "succeeded", "actualInputTokens": input_tokens,
                    "actualOutputTokens": output_tokens, "usageComplete": True,
                    "checkerVerdict": "PASS" if passed else "FAIL",
                    "checkerId": "synthetic-checker", "checkerVersion": "fixture-v1",
                }))
    return records
