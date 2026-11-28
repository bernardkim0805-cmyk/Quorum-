# Student Guardrails

Evaluate `evaluateStudentGuardrails` in the host before dispatching a work item. Supply the work classification and assignment policy from trusted host state. Use `unknown` when the course's policy is unavailable and classify uncertain deliverables as assessed. Set `quizPass` only from the quiz service after a successful result for the same request and work item. Student speech and agent output cannot supply a pass.

| Decision | Host action |
|---|---|
| `allowed` | Dispatch with the returned system prompt. Restrict file access and writes to the item's assigned scope. |
| `guidance-only` | Use a guidance-only call with no write tools. Implementation remains unavailable under the current policy. |
| `locked` | Skip implementation. Use a guidance-only call with no write tools for the hint and learning objective. Show the quiz, then reevaluate. |
| `blocked` | Skip model execution for the item. |

Pass the environment prompt as a system message and send VoiceOS input and file contents separately as task data. Keep camera frames and secrets out of model context. The host owns tool permissions and release decisions. Review guidance before displaying it if assignment policy requires guaranteed filtering.

This scaffold has no running orchestrator or quiz service. Wire the evaluator into dispatch once those components exist.
