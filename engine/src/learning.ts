// Learning hooks for Bernard's learner. SHADOW MODE: learned scores are
// compared against, never acted on.
//
//  - QualitySnapshot: a versioned, frozen set of per-model quality scores.
//    Scores may be fractional (e.g. an EMA of 3.7).
//  - Pass one as runTask(..., { shadowSnapshot }). Routing still uses the seed
//    scores; each step also records a ShadowEvent saying what the snapshot
//    would have picked.
//  - jsonlFileSink(path): an ObservationSink that appends one JSON event per
//    line, for a Python learner to read.
//
// Not done on purpose: learned scores do not replace the 1-5 table scores, and
// scikit-learn probabilities are not used as quality. Turning shadow into live
// routing needs an agreed decision (see README).

import { open, mkdir } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname } from "node:path";
import { models, PRICES_CHECKED } from "./models.js";
import type { Quality, StepType } from "./models.js";
import type { Candidate } from "./agents.js";
import type { EngineEvent, ObservationSink } from "./events.js";

const TYPES: StepType[] = ["summarize", "research", "write", "code", "plan", "check"];

export interface QualitySnapshot {
  readonly schemaVersion: 1;
  readonly version: string; // e.g. "ema-2026-11-28T18:00"
  readonly createdAt: string;
  readonly source: "seed" | "learned";
  readonly scores: Readonly<Record<string, Readonly<Partial<Quality>>>>; // modelId -> scores 1-5
  readonly tokenFactors: Readonly<Record<string, number>>; // modelId -> relative token use (1 = average)
}

// Copies the input and freezes it, so nobody can change a snapshot after the fact.
export function makeSnapshot(input: {
  version: string;
  source: "seed" | "learned";
  scores: Record<string, Partial<Quality>>;
  tokenFactors?: Record<string, number>;
  createdAt?: string;
}): QualitySnapshot {
  if (!input.version) {
    throw new Error("a quality snapshot needs a version");
  }
  const scores: Record<string, Partial<Quality>> = {};
  for (const modelId of Object.keys(input.scores)) {
    const row: Partial<Quality> = {};
    for (const type of TYPES) {
      const value = input.scores[modelId][type];
      if (value === undefined) {
        continue;
      }
      if (typeof value !== "number" || isNaN(value) || value < 1 || value > 5) {
        throw new Error("score for " + modelId + " / " + type + " must be a number from 1 to 5");
      }
      row[type] = value;
    }
    scores[modelId] = Object.freeze(row);
  }
  const factors: Record<string, number> = {};
  for (const modelId of Object.keys(input.tokenFactors || {})) {
    const value = (input.tokenFactors as Record<string, number>)[modelId];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      factors[modelId] = value;
    }
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    version: input.version,
    createdAt: input.createdAt ?? new Date().toISOString(),
    source: input.source,
    scores: Object.freeze(scores),
    tokenFactors: Object.freeze(factors),
  });
}

// The table's starting scores, as a snapshot.
export function seedSnapshot(): QualitySnapshot {
  const scores: Record<string, Partial<Quality>> = {};
  for (const model of models) {
    scores[model.name] = { ...model.quality };
  }
  return makeSnapshot({ version: "seed-" + PRICES_CHECKED, source: "seed", scores: scores, createdAt: PRICES_CHECKED });
}

// Copies of the candidates with the snapshot's scores and token factors laid on top.
export function applySnapshot(pool: Candidate[], snapshot: QualitySnapshot): Candidate[] {
  const out: Candidate[] = [];
  for (const c of pool) {
    const quality = { ...c.quality };
    const learned = snapshot.scores[c.modelId];
    if (learned) {
      for (const type of TYPES) {
        if (learned[type] !== undefined) {
          quality[type] = learned[type] as number;
        }
      }
    }
    out.push({ ...c, quality: quality, tokenFactor: snapshot.tokenFactors[c.modelId] ?? c.tokenFactor });
  }
  return out;
}

// Appends events as JSON lines. Write failures are swallowed by the engine
// (record() in events.ts), so a full disk never stops a run.
export function jsonlFileSink(path: string): ObservationSink {
  let pending = Promise.resolve();
  return {
    emit(event: EngineEvent) {
      const line = JSON.stringify(event) + "\n";
      const write = pending.then(async () => {
        await mkdir(dirname(path), { recursive: true, mode: 0o700 });
        const file = await open(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
        try {
          await file.chmod(0o600);
          await file.writeFile(line, "utf8");
        } finally {
          await file.close();
        }
      });
      pending = write.catch(() => {});
      return write;
    },
  };
}
