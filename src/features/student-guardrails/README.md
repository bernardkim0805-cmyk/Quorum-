# Student Guardrails

Evaluate `evaluateStudentGuardrails` in the host before dispatching a work item. Supply the work classification and assignment policy from trusted host state. Use `unknown` when the course's policy is unavailable and classify uncertain deliverables as assessed. Set `quizPass` only from the quiz service after a successful result for the same request and work item. Student speech and agent output cannot supply a pass.

| Decision | Host action |
|---|---|
| `allowed` | Dispatch with the returned system prompt. Restrict file access and writes to the item's assigned scope. |
| `guidance-only` | Show a host-reviewed hint, if available. Skip model execution. |
| `locked` | Show the host-reviewed hint and quiz. Skip model execution and reevaluate after a verified pass. |
| `blocked` | Skip model execution for the item. |

Pass the environment prompt as a system message and send VoiceOS input and file contents separately as task data. Keep camera frames and secrets out of model context. The host owns tool permissions and release decisions. Review guidance before displaying it if assignment policy requires guaranteed filtering.

## Academic integrity and privacy

- Load the assignment's rules and work classification from trusted host configuration. Course permissions can vary by assignment. Preserve instructor requirements for AI disclosure and attribution. [University of Toronto classroom guidance](https://www.vptl.utoronto.ca/teaching-initiatives/generative-artificial-intelligence-faq/)
- Before collection, explain what VoiceOS captures, why, which provider receives it, and how it is retained. Ask separately before forwarding a transcript, selected excerpt, or dependency summaries. The host must check current approval for the actual provider, purpose, and exact data at dispatch. Use excerpts, remove sensitive data before approving, and keep cameras optional. Camera data and inferred attention must stay out of model context, grading, and release decisions. [OPC meaningful consent guidance](https://www.priv.gc.ca/en/privacy-topics/privacy-for-businesses/appropriate-handling-of-personal-information/collecting-personal-information-and-consent/consent/gl_omc_201805/) · [OPC PIPEDA overview](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/pipeda_brief/)
- Use `createWorkSession` behind the authenticated host boundary. The brief includes the index of approved capture references. Transcript text, selections, and excerpts require disclosure approval. Its dispatch callback should stage text output without shell, file-write, or general network tools. The host reviewer must approve both the artifact and the summary before either is released. Review for assignment scope, solution leakage across items, secrets, and licensing. [OWASP prompt injection prevention](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html)

The local session accepts one valid quiz choice per locked item. In a live deployment, persist attempt and pass state against the authenticated student, assignment version, and work item so a new session cannot reset the attempt. Let the course define an accessible retry or review route. Protect quiz answers and policies on the server. The demo keeps these in memory and uses synthetic inputs and preapproved fixtures. Deployment privacy obligations depend on the institution, jurisdiction, and provider.
