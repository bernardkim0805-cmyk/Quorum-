"""Pre-dispatch features and supplied execution outcomes for supervised learning."""

from typing import Annotated, Literal, Self

from pydantic import Field, model_validator

from .models import Identifier, StepType, StrictModel

Count = Annotated[int, Field(ge=0, le=1000000000000)]
Amount = Annotated[float, Field(ge=0)]


class CandidateFeatures(StrictModel):
    model_id: Identifier = Field(alias="modelId")
    model_version: Identifier = Field(alias="modelVersion")
    task_family: Identifier = Field(alias="taskFamily")
    step_type: StepType = Field(alias="stepType")
    difficulty: Annotated[int, Field(ge=1, le=3)]
    context_chars: Count = Field(alias="contextChars")
    dependency_count: Count = Field(alias="dependencyCount")
    requested_output_tokens: Annotated[int, Field(ge=1, le=1000000000)] = Field(alias="requestedOutputTokens")


class ExecutionRecord(StrictModel):
    schema_version: Literal[1] = Field(alias="schemaVersion")
    record_id: Identifier = Field(alias="recordId")
    task_group_id: Identifier = Field(alias="taskGroupId")
    run_id: Identifier = Field(alias="runId")
    attempt_id: Identifier = Field(alias="attemptId")
    synthetic: bool
    features: CandidateFeatures
    outcome: Literal["succeeded", "failed", "cancelled", "unknown_outcome"]
    actual_input_tokens: Count | None = Field(alias="actualInputTokens")
    actual_output_tokens: Count | None = Field(alias="actualOutputTokens")
    usage_complete: bool = Field(alias="usageComplete")
    checker_verdict: Literal["PASS", "FAIL"] | None = Field(alias="checkerVerdict")
    checker_id: Identifier | None = Field(alias="checkerId")
    checker_version: Identifier | None = Field(alias="checkerVersion")

    @model_validator(mode="after")
    def check_outcomes(self) -> Self:
        complete = self.actual_input_tokens is not None and self.actual_output_tokens is not None
        if self.usage_complete != complete:
            raise ValueError("Usage coverage must match available counts.")
        assessed = self.checker_verdict is not None
        if assessed and (self.outcome != "succeeded" or self.checker_id is None or self.checker_version is None):
            raise ValueError("Verdicts require a completed response and assessment provenance.")
        if not assessed and (self.checker_id is not None or self.checker_version is not None):
            raise ValueError("Assessment provenance requires a verdict.")
        return self


class Pricing(StrictModel):
    model_id: Identifier = Field(alias="modelId")
    model_version: Identifier = Field(alias="modelVersion")
    pricing_version: Identifier = Field(alias="pricingVersion")
    input_usd_per_million: Amount = Field(alias="inputUsdPerMillion")
    output_usd_per_million: Amount = Field(alias="outputUsdPerMillion")


class PredictionRequest(StrictModel):
    features: CandidateFeatures
    pricing: Pricing

    @model_validator(mode="after")
    def check_pricing_key(self) -> Self:
        if (self.features.model_id, self.features.model_version) != (self.pricing.model_id, self.pricing.model_version):
            raise ValueError("Pricing must match the candidate model/version.")
        return self
