# Quorum MVP and branch handoff

Quorum is a VoiceOS-first workspace for coordinating AI agents. A user describes a goal while pointing at relevant work. Quorum turns that goal into dependent tasks, routes each task to an agent, and shares approved results across the plan. The user can steer the tradeoff between project quality and token efficiency.

The intended UI feels like a group chat with a shared task plan, progress updates, and results. Student assignments are one workflow. They add course-specific restrictions and a quiz gate for assessed code. The runnable branch demo covers that workflow.

## Run the local demo

Use Node.js 22.13 or newer for the demo and test runner.

```bash
npm install
npm run demo
```

The CLI uses a sample final transcript and selected file excerpt. It prints the agent assignments, runs setup, and asks a quiz question before releasing the weighted-grade implementation. After a correct answer, it runs a review agent that executes a check against the generated demo artifact. You can supply a transcript and quiz choice to reproduce either path.

```bash
npm run demo -- "Use twenty percent quality and eighty percent token efficiency" b
npm run demo -- "Use sixty percent quality and forty percent token efficiency" a
```

The demo uses local, deterministic agents for a predefined assignment. Live VoiceOS capture and provider calls enter through the transcript and dispatch interfaces. The host supplies course policy, approved context, reviewed quizzes, and assignment steps. The session runs dependencies serially, enforces quiz gates before dispatch, and passes completed dependency summaries to the next agent.

## Merge handoff

This checkout includes Justin's environment and guardrail work plus local integration fixtures. Review the following seams when merging the team branches.

| Owner | What this checkout has | What connects at merge |
|---|---|---|
| Bernard | A final-transcript input, capture brief, and dispatch callback | Connect VoiceOS MCP capture to the approved context. Bind registered agent connections to dispatch and feed measured usage into the efficiency checker. |
| Sharvesh | A predefined dependency graph and a fallback planner with fixed quality scores and token estimates | Supply work division and model routing through `OrchestrationAlgorithm.createPlan`. Use measured costs, tokens, and model benchmarks when available. |
| Kenneth | UI contracts and terminal output | Connect chat, plan progress, approved artifacts, and user preferences to the UI. Coordinate video production with the team. |
| Justin | Workspace and assignment prompts, context disclosure, output review boundary, and assignment-policy enforcement | Keep mode selection, context approval, and output review in the production host. |
| Mars | A reviewed multiple-choice fixture and an in-memory quiz gate | Connect learn-isolation, teaching, quiz verification, and camera input. Keep camera signals out of grading and unlock decisions. Replace demo-only quiz state with verified host state. |

### Request and dispatch lifecycle

1. VoiceOS captures a confirmed instruction and approved context. Pass the instruction and structured `quality_percent` or `preference` fields to [`prepareHostWorkSession`](src/features/environment/voice-session.ts), along with the host's algorithm and dispatcher. Typed requests use the same entry point and can extract explicit settings from the request text.
2. The planner returns an `OrchestrationPlan` with stable request and work item IDs, assignments, estimated tokens, and optional `dependsOn` IDs. The CLI's [fallback planner](src/features/algorithm/planner.ts) routes a fixed list of steps. The merge should supply real task decomposition.
3. The host opens a [work session](src/features/environment/session.ts) with the plan, trusted per-item policy, approved context, the dispatcher, and review controls. It runs dependencies serially and skips model calls for blocked, guidance-only, and locked items.
4. For eligible items, [`prepareWorkItem`](src/features/environment/runtime.ts) builds separate system and user messages. Every user message starts with the same request brief. Transcript and selection text require approval, and file excerpts and upstream summaries are approved per item. The host binds a ready-to-use agent connection from Bernard's registration flow to dispatch.
5. Dispatch returns a summary and artifact. The host reviewer must approve both before the session releases either or makes the summary available to downstream work. A refused review leaves the item withheld. In assignment mode, verified quiz progress can unlock only the matching work item.

### Placeholders to resolve

- **Workspace mode.** General collaboration uses an empty policy map and `mode: 'workspace'`. Assignment sessions use trusted per-item policies and default to `mode: 'assignment'`. The production host selects the mode from its authorized workspace configuration. Both modes require context approval and output review.
- **Live capture and execution.** The CLI supplies sample inputs and deterministic outputs. The production host owns VoiceOS event wiring, context approval, dispatch through registered agent connections, and output review.
- **Efficiency.** A spoken “40% token efficient” means 40% efficiency and 60% quality. The split changes routing in the fallback planner. A token budget is a separate estimate constraint. Actual token usage, cost, latency, and supported parallel execution remain integration work.
- **Session storage.** Plans, results, and quiz attempts are in memory. The CLI shows output in the terminal. Shared task state, durable quiz attempts, and any workspace file writes belong to the production host. Review state and quiz answers stay on the server.

See the [environment integration guide](src/features/environment/README.md) and [academic integrity and privacy rules](src/features/student-guardrails/README.md) for the host-side controls.

## Feature contracts

| Feature | Contract | Owner branch |
|---|---|---|
| VoiceOS input | `src/features/voice/contracts.ts` | `feature/voiceos` |
| Camera input | `src/features/camera/contracts.ts` | `feature/camera-input` |
| Orchestration algorithm | `src/features/algorithm/contracts.ts` | `feature/orchestration-algorithm` |
| Learning backend | `src/features/learning/contracts.ts` | `feature/ml-learning-backend` |
| Agent connections | `src/features/agents/contracts.ts` | `feature/connected-agents` |
| UI integration | `src/features/ui/contracts.ts` | `feature/ui` |

## Shared types

Shared request, preference, agent, work-item, and plan types live in `src/types.ts`.

## Team workflow

1. Check the shared contracts and the owner handoff above before integrating a feature branch.
2. Connect the production component at the existing boundary. Coordinate changes to exported interfaces with the branches that consume them.
3. Run `npm run check` and both demo commands before opening the integration pull request. The correct answer should release the artifact and run the review. The wrong answer should leave implementation locked and review waiting.

Contributors with write access can push their feature branches to this repository. Other contributors can fork this public repository, push branches to their forks, and open pull requests against `main`. The branch names in the table are suggestions and must be unique within the repository.

## Download source

Use **Code → Download ZIP** on GitHub, or run `npm run download`.

## Validate contracts

```bash
npm install
npm run check
npm test
```
