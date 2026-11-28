"""Transactional, local-only model/step quality calibration."""

from contextlib import contextmanager
import hashlib
import json
from pathlib import Path
import sqlite3

from .models import Feedback, ScoreKey, Seed

ALPHA = 0.2


class LearningError(Exception):
    """Fixed error codes, safe to return without raw input or database details."""


class QualityLearner:
    def __init__(self, database: str | Path):
        """Open private local state and initialize the versioned schema."""
        path = Path(database)
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        path.touch(mode=0o600, exist_ok=True)
        path.chmod(0o600)
        self.connection = sqlite3.connect(path, isolation_level=None, timeout=5)
        self.connection.row_factory = sqlite3.Row
        try:
            with self._transaction():
                version = self.connection.execute("PRAGMA user_version").fetchone()[0]
                if version not in (0, 1):
                    raise LearningError("unsupported_schema")
                self.connection.execute("""
                    CREATE TABLE IF NOT EXISTS scores (
                        model_id TEXT NOT NULL, model_version TEXT NOT NULL,
                        step_type TEXT NOT NULL, initial_score REAL NOT NULL,
                        score REAL NOT NULL CHECK(score BETWEEN 1 AND 5),
                        sample_count INTEGER NOT NULL DEFAULT 0,
                        PRIMARY KEY (model_id, model_version, step_type)
                    )
                """)
                self.connection.execute("""
                    CREATE TABLE IF NOT EXISTS feedback (
                        event_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,
                        quality_attempt_id TEXT UNIQUE,
                        payload_json TEXT NOT NULL, result_json TEXT NOT NULL
                    )
                """)
                self.connection.execute("PRAGMA user_version = 1")
        except BaseException:
            self.connection.close()
            raise

    @contextmanager
    def _transaction(self):
        """Serialize writers so score changes and deduplication commit together."""
        self.connection.execute("BEGIN IMMEDIATE")
        try:
            yield
        except BaseException:
            self.connection.rollback()
            raise
        else:
            self.connection.commit()

    def close(self) -> None:
        self.connection.close()

    def _read(self, key: ScoreKey) -> sqlite3.Row | None:
        return self.connection.execute(
            "SELECT * FROM scores WHERE model_id=? AND model_version=? AND step_type=?",
            (key.model_id, key.model_version, key.step_type),
        ).fetchone()

    @staticmethod
    def _public(row: sqlite3.Row) -> dict:
        return {
            "modelId": row["model_id"], "modelVersion": row["model_version"],
            "stepType": row["step_type"], "score": row["score"],
            "initialScore": row["initial_score"], "sampleCount": row["sample_count"],
            "scoreVersion": row["sample_count"],
        }

    def get_quality(self, key: ScoreKey) -> dict | None:
        """Unknown model versions/types stay unknown; never invent a prior."""
        row = self._read(key)
        return None if row is None else self._public(row)

    def seed(self, request: Seed) -> dict:
        """Initialize from the router's explicit prior without resetting learning."""
        with self._transaction():
            row = self._read(request)
            if row is not None:
                if row["initial_score"] != request.score:
                    raise LearningError("seed_conflict")
            else:
                self.connection.execute(
                    "INSERT INTO scores VALUES (?, ?, ?, ?, ?, 0)",
                    (request.model_id, request.model_version, request.step_type,
                     request.score, request.score),
                )
            return self.get_quality(request)

    def observe(self, feedback: Feedback) -> dict:
        """Apply one attributed quality observation, or journal an operational error."""
        payload = json.dumps(feedback.model_dump(by_alias=True), sort_keys=True, separators=(",", ":"))
        fingerprint = hashlib.sha256(payload.encode()).hexdigest()
        with self._transaction():
            previous = self.connection.execute(
                "SELECT fingerprint, result_json FROM feedback WHERE event_id=?",
                (feedback.event_id,),
            ).fetchone()
            if previous is not None:
                if previous["fingerprint"] != fingerprint:
                    raise LearningError("event_conflict")
                # A replay returns the original receipt, not today's score snapshot.
                return {**json.loads(previous["result_json"]), "duplicate": True, "applied": False}

            row = self._read(feedback)
            if row is None:
                raise LearningError("score_not_seeded")
            applied = feedback.signal != "operational_error"
            if applied and self.connection.execute(
                "SELECT 1 FROM feedback WHERE quality_attempt_id=?", (feedback.attempt_id,),
            ).fetchone():
                raise LearningError("attempt_already_assessed")

            old_score = row["score"]
            observation = None
            if applied:
                observation = {
                    "check_pass": 4.0, "check_fail": 2.0,
                    "step_score": feedback.observed_score,
                }[feedback.signal]
                new_score = round(max(1.0, min(5.0, (1 - ALPHA) * old_score + ALPHA * observation)), 12)
                self.connection.execute(
                    """UPDATE scores SET score=?, sample_count=sample_count+1
                       WHERE model_id=? AND model_version=? AND step_type=?""",
                    (new_score, feedback.model_id, feedback.model_version, feedback.step_type),
                )
            result = {
                "eventId": feedback.event_id, "applied": applied, "duplicate": False,
                "reason": "quality_updated" if applied else "operational_only",
                "previousScore": old_score, "observation": observation,
                "quality": self.get_quality(feedback),
            }
            self.connection.execute(
                "INSERT INTO feedback VALUES (?, ?, ?, ?, ?)",
                (feedback.event_id, fingerprint, feedback.attempt_id if applied else None,
                 payload, json.dumps(result, sort_keys=True)),
            )
            return result

    def snapshot(self) -> dict:
        """Export candidate scores with a content version for router review."""
        rows = self.connection.execute(
            "SELECT * FROM scores ORDER BY model_id, model_version, step_type"
        ).fetchall()
        scores = [self._public(row) for row in rows]
        version = hashlib.sha256(json.dumps(scores, sort_keys=True).encode()).hexdigest()
        return {"schemaVersion": 1, "algorithm": "ema-v1", "alpha": ALPHA,
                "snapshotId": version, "scores": scores}
