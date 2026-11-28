# Machine-Learning Learning Backend

Owns feedback collection and future policy improvement.

## Contract

Implement `LearningBackend` from `contracts.ts`.

## Responsibilities

- Submit ratings and notes.
- Store request, plan, preference, and outcome context.
- Expose future model or policy updates to the algorithm through its own implementation boundary.

The MVP contract is intentionally provider-independent.

## First Python implementation

The [local quality learner](../../../services/learning/README.md) now implements the supplied moving-average update with strict feedback validation, private SQLite persistence, replay protection, and a JSON-lines bridge. It is separate from the existing `LearningBackend` contract; the router/executor adapter remains to be integrated. See its [function walkthrough](../../../services/learning/WALKTHROUGH.md) for Python/Racket parallels.

The [scikit-learn extension](../../../services/learning/SCIKIT.md) adds strict execution records, offline classifier/regressor training, grouped evaluation, versioned local artifacts, and advisory predictions with model-specific token pricing. Synthetic models are smoke-only; predictions do not automatically change routing.

## Evaluator preparation

[Synthetic checker fixtures](fixtures/README.md) supply preference-dependent candidate rankings and execution/accounting cases. Agents supply answer validation and quality signals; the checker measures the user's chosen tradeoff. The fixtures do not represent real algorithm performance. The [objective specification](../../../docs/plans/preference-efficiency.md), [telemetry proposal](../../../docs/plans/efficiency-telemetry.md), and [baseline plan](../../../docs/plans/efficiency-baseline.md) describe the next integration boundary.
