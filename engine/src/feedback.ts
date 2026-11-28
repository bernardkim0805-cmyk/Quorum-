// Commands accepted by quorum_learning's existing strict Python JSONL protocol.
// The connection owner supplies transport; no subprocess or network is hidden here.
import type { AttemptEvent, ObservationSink } from "./events.js";

export interface LearningCommand {
  command: "observe";
  eventId: string;
  runId: string;
  attemptId: string;
  modelId: string;
  modelVersion: string;
  stepType: string;
  sourceId: string;
  sourceVersion: string;
  signal: "check_pass" | "check_fail";
}

export function createLearningObserver(write: (command: LearningCommand) => void | Promise<void>): ObservationSink {
  const attempts = new Map<string, AttemptEvent>();
  return {
    emit(event) {
      if (event.kind === "attempt" && (event.role === "execution" || event.role === "retry")) {
        // Bounded metadata only; deduplication remains the Python learner's job.
        if (attempts.size >= 1024) attempts.delete(attempts.keys().next().value!);
        attempts.set(event.attemptId, event);
        return;
      }
      if (event.kind !== "check" || event.verdict === "UNKNOWN" || event.checker === "mock" || !event.checkedAttemptId || !event.checkerVersion) return;
      const target = attempts.get(event.checkedAttemptId);
      if (!target || !target.modelVersion || target.outcome !== "succeeded" || !target.stepType || target.runId !== event.runId || target.stepId !== event.stepId) return;
      const sourceId = event.checker === "rules" ? "quorum-rules" : event.checkerAgentId;
      if (!sourceId) return;
      return write({ command: "observe", eventId: event.eventId, runId: event.runId, attemptId: target.attemptId, modelId: target.modelId, modelVersion: target.modelVersion, stepType: target.stepType, sourceId, sourceVersion: event.checkerVersion, signal: event.verdict === "PASS" ? "check_pass" : "check_fail" });
    },
  };
}
