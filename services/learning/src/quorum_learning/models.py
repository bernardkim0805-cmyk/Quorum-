"""Strict local JSON commands. Feedback targets the evaluated model's attempt."""

from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator

Identifier = Annotated[str, Field(min_length=1, max_length=128)]
Score = Annotated[float, Field(ge=1, le=5)]
StepType = Literal["summarize", "research", "write", "code", "plan", "check"]
FailureCategory = Literal[
    "config_invalid", "credential_missing", "not_allowed", "auth_failed",
    "permission_denied", "rate_limited", "timeout", "network", "provider_error",
    "invalid_response", "response_too_large", "unknown_outcome",
]


class StrictModel(BaseModel):
    model_config = ConfigDict(
        strict=True, extra="forbid", frozen=True, allow_inf_nan=False,
        populate_by_name=True,
    )


class ScoreKey(StrictModel):
    model_id: Identifier = Field(alias="modelId")
    model_version: Identifier = Field(alias="modelVersion")
    step_type: StepType = Field(alias="stepType")


class Seed(ScoreKey):
    command: Literal["seed"]
    score: Score


class Get(ScoreKey):
    command: Literal["get"]


class Feedback(ScoreKey):
    command: Literal["observe"]
    event_id: Identifier = Field(alias="eventId")
    run_id: Identifier = Field(alias="runId")
    attempt_id: Identifier = Field(alias="attemptId")
    source_id: Identifier = Field(alias="sourceId")
    source_version: Identifier = Field(alias="sourceVersion")
    signal: Literal["check_pass", "check_fail", "step_score", "operational_error"]
    observed_score: Score | None = Field(default=None, alias="observedScore")
    failure_category: FailureCategory | None = Field(default=None, alias="failureCategory")

    @model_validator(mode="after")
    def check_signal_fields(self) -> Self:
        """Reject ambiguous or misattributed score/error payloads."""
        if (self.signal == "step_score") != (self.observed_score is not None):
            raise ValueError("Only step_score requires observedScore.")
        if (self.signal == "operational_error") != (self.failure_category is not None):
            raise ValueError("Only operational_error requires failureCategory.")
        return self


class Snapshot(StrictModel):
    command: Literal["snapshot"]


Command = Annotated[Seed | Get | Feedback | Snapshot, Field(discriminator="command")]
COMMAND_ADAPTER = TypeAdapter(Command)
