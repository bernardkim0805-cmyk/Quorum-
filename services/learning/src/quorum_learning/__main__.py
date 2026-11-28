"""Local JSON-lines bridge; no network listener or external provider calls."""

import argparse
import json
import sqlite3
import sys

from pydantic import ValidationError

from .learner import LearningError, QualityLearner
from .models import COMMAND_ADAPTER, Feedback, Get, Seed

MAX_LINE_BYTES = 65536


def execute(learner: QualityLearner, line: str) -> dict:
    """Validate one command and return a sanitized result."""
    try:
        if len(line.encode()) > MAX_LINE_BYTES:
            return {"ok": False, "error": "request_too_large"}
        command = COMMAND_ADAPTER.validate_json(line)
        if isinstance(command, Seed):
            result = learner.seed(command)
        elif isinstance(command, Get):
            result = learner.get_quality(command)
        elif isinstance(command, Feedback):
            result = learner.observe(command)
        else:
            result = learner.snapshot()
        return {"ok": True, "result": result}
    except ValidationError:
        return {"ok": False, "error": "invalid_request"}
    except LearningError as error:
        return {"ok": False, "error": str(error)}
    except sqlite3.Error:
        return {"ok": False, "error": "storage_error"}


def main() -> int:
    parser = argparse.ArgumentParser(description="Local Quorum quality calibration")
    parser.add_argument("--db", default=".local/data/learning/quality.sqlite3")
    arguments = parser.parse_args()
    try:
        learner = QualityLearner(arguments.db)
    except (OSError, sqlite3.Error, LearningError):
        print(json.dumps({"ok": False, "error": "storage_unavailable"}), flush=True)
        return 1
    try:
        # Bound reads as well as validation; drain oversized lines without parsing.
        while line := sys.stdin.buffer.readline(MAX_LINE_BYTES + 1):
            if len(line) > MAX_LINE_BYTES:
                while not line.endswith(b"\n"):
                    line = sys.stdin.buffer.readline(MAX_LINE_BYTES + 1)
                    if not line:
                        break
                response = {"ok": False, "error": "request_too_large"}
            else:
                try:
                    response = execute(learner, line.decode("utf-8"))
                except UnicodeDecodeError:
                    response = {"ok": False, "error": "invalid_request"}
            print(json.dumps(response, allow_nan=False), flush=True)
    finally:
        learner.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
