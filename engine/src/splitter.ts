// Turns a task into 1-6 typed steps with one AI call.
//
//   splitTask(task) -> { steps, usedFallback, note, tokensIn, tokensOut }
//
// The reply is checked before we trust it: unknown types and duplicate ids are
// dropped, difficulty is fixed to 1-3, missing or self dependencies are removed
// and loops are rejected. If nothing usable is left we use a safe default plan
// (summarize -> explain + quiz -> check). MOCK_AI=true returns the example plan.

import type { Provider, StepType } from "./models.js";
import { estimateCost } from "./pickModel.js";
import { routingCandidates, capableOf, getConnectedAgents } from "./agents.js";
import type { Candidate } from "./agents.js";
import { callAgent, AgentCallError } from "./adapters.js";
import { newId, newRunContext } from "./events.js";
import type { RunContext } from "./events.js";
import type { Step } from "./types.js";

// Preferred planners, tried in order when the user has connected them. If one
// errors or its reply is unusable, the next one plans.
// Groq qwen first: free and fast. Hydrogen as backup: slower, and it was
// returning 503s and 402s on 2026-11-28.
export const PLANNERS: { provider: Provider; name: string }[] = [
  { provider: "groq", name: "qwen/qwen3.8-27b" },
  { provider: "google", name: "gemini-4-hydrogen" },
];
const MAX_STEPS = 6;
const VALID_TYPES: StepType[] = ["summarize", "research", "write", "code", "plan", "check"];

export interface SplitResult {
  steps: Step[];
  usedFallback: boolean;
  note: string; // plain language: what happened and anything we fixed
  plannerModel: string | null; // which planner made the plan; null = default plan or mock
  tokensIn: number; // all planner calls added up, including ones that failed
  tokensOut: number;
  costUsd: number; // all planner calls added up
}

// The teaching example from the prompt. Also what mock mode returns.
export function examplePlan(): Step[] {
  return [
    {
      id: "s1",
      type: "summarize",
      description: "List the key ideas of photosynthesis: inputs, outputs, where it happens and the overall equation.",
      difficulty: 1,
      dependsOn: [],
      critical: false,
    },
    {
      id: "s2",
      type: "write",
      description: "Explain photosynthesis to the student step by step, with one worked example.",
      difficulty: 2,
      dependsOn: ["s1"],
      critical: false,
    },
    {
      id: "s3",
      type: "plan",
      description: "Make 3 quiz questions that test understanding of photosynthesis, as JSON.",
      difficulty: 2,
      dependsOn: ["s1"],
      critical: false,
    },
    {
      id: "s4",
      type: "check",
      description: "Check the explanation and the quiz are correct and match what the student asked.",
      difficulty: 3,
      dependsOn: ["s2", "s3"],
      critical: true,
    },
  ];
}

// Used when no planner reply can be trusted. Same teaching shape as the
// example: summarize -> (explain and quiz at the same time) -> check.
export function fallbackPlan(): Step[] {
  return [
    {
      id: "s1",
      type: "summarize",
      description: "List the key ideas, formulas and definitions the student needs for this task.",
      difficulty: 1,
      dependsOn: [],
      critical: false,
    },
    {
      id: "s2",
      type: "write",
      description: "Explain the concept to the student step by step, with one worked example.",
      difficulty: 2,
      dependsOn: ["s1"],
      critical: false,
    },
    {
      id: "s3",
      type: "plan",
      description: "Make 3 quiz questions that test understanding of the concept, as JSON.",
      difficulty: 2,
      dependsOn: ["s1"],
      critical: false,
    },
    {
      id: "s4",
      type: "check",
      description: "Check the explanation and the quiz are correct and match what the student asked.",
      difficulty: 3,
      dependsOn: ["s2", "s3"],
      critical: true,
    },
  ];
}

const PLANNER_PROMPT =
  "You split a student's request into steps for a teaching app. Each step is sent to a different AI model.\n" +
  "\n" +
  "Rules:\n" +
  "- Use 1 to 6 steps. If the request is simple, use exactly 1 step. Splitting has a cost.\n" +
  "- Each step has one type: summarize, research, write, code, plan, check.\n" +
  "  summarize = key concepts/formulas. research = facts. write = explain to the student.\n" +
  "  code = write code. plan = make a quiz or an ordered plan. check = review earlier work.\n" +
  "- difficulty is 1 (easy), 2 (medium) or 3 (hard). If unsure, pick the higher one.\n" +
  "- dependsOn lists the ids of steps whose OUTPUT this step needs. Leave it empty otherwise,\n" +
  "  so independent steps can run at the same time.\n" +
  "- With 3 or more steps, the last step is a check with critical: true.\n" +
  "- Reply with JSON only. No other text.\n" +
  "\n" +
  'Format: {"steps": [{"id": "s1", "type": "...", "description": "...", "difficulty": 1, "dependsOn": [], "critical": false}]}\n' +
  "\n" +
  'Example (simple). Request: "What is 15% of 80?"\n' +
  JSON.stringify({
    steps: [{ id: "s1", type: "write", description: "Show how to work out 15% of 80.", difficulty: 1, dependsOn: [], critical: false }],
  }) +
  "\n\n" +
  "Example (teaching). Request: \"I don't get photosynthesis, teach me and test me.\"\n" +
  "The explanation and the quiz both only need the summary, so they run at the same time.\n" +
  JSON.stringify({ steps: examplePlan() });

// Find the JSON in a reply that may have code fences or chatter around it.
export function extractJson(text: string): unknown | null {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();

  try {
    return JSON.parse(cleaned);
  } catch (err) {
    // keep looking
  }

  const objStart = cleaned.indexOf("{");
  const objEnd = cleaned.lastIndexOf("}");
  const arrStart = cleaned.indexOf("[");
  const arrEnd = cleaned.lastIndexOf("]");
  const objOk = objStart !== -1 && objEnd > objStart;
  const arrOk = arrStart !== -1 && arrEnd > arrStart;

  // Try whichever bracket comes first, then the other.
  const tries: string[] = [];
  if (objOk && (!arrOk || objStart < arrStart)) {
    tries.push(cleaned.slice(objStart, objEnd + 1));
    if (arrOk) {
      tries.push(cleaned.slice(arrStart, arrEnd + 1));
    }
  } else if (arrOk) {
    tries.push(cleaned.slice(arrStart, arrEnd + 1));
    if (objOk) {
      tries.push(cleaned.slice(objStart, objEnd + 1));
    }
  }

  for (const attempt of tries) {
    try {
      return JSON.parse(attempt);
    } catch (err) {
      // try the next one
    }
  }
  return null;
}

// True if the steps depend on each other in a circle (s1 -> s2 -> s1).
export function hasLoop(steps: Step[]): boolean {
  const waiting: Record<string, number> = {};
  for (const step of steps) {
    waiting[step.id] = step.dependsOn.length;
  }

  // Keep taking steps that have nothing left to wait for.
  const done: string[] = [];
  let progress = true;
  while (progress) {
    progress = false;
    for (const step of steps) {
      if (done.includes(step.id) || waiting[step.id] > 0) {
        continue;
      }
      done.push(step.id);
      progress = true;
      for (const other of steps) {
        if (other.dependsOn.includes(step.id)) {
          waiting[other.id] = waiting[other.id] - 1;
        }
      }
    }
  }
  // Anything never taken is stuck in a loop.
  return done.length < steps.length;
}

export function validatePlan(raw: unknown): { steps: Step[]; problems: string[]; loop: boolean } {
  const problems: string[] = [];

  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw !== null && typeof raw === "object" && Array.isArray((raw as { steps?: unknown }).steps)) {
    list = (raw as { steps: unknown[] }).steps;
  } else {
    problems.push("reply had no list of steps");
    return { steps: [], problems: problems, loop: false };
  }

  const steps: Step[] = [];
  const rawDeps: Record<string, unknown> = {};

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (item === null || typeof item !== "object") {
      problems.push("dropped step " + (i + 1) + " (not an object)");
      continue;
    }
    const s = item as Record<string, unknown>;

    const type = String(s.type || "").trim().toLowerCase() as StepType;
    if (!VALID_TYPES.includes(type)) {
      problems.push("dropped step " + (i + 1) + ' (unknown type "' + String(s.type) + '")');
      continue;
    }

    let id = String(s.id || "").trim();
    if (id === "") {
      id = "s" + (i + 1);
    }
    let duplicate = false;
    for (const existing of steps) {
      if (existing.id === id) {
        duplicate = true;
      }
    }
    if (duplicate) {
      problems.push('dropped duplicate step id "' + id + '"');
      continue;
    }

    let difficulty = Math.round(Number(s.difficulty));
    if (isNaN(difficulty)) {
      problems.push(id + ": difficulty missing, set to 3");
      difficulty = 3;
    } else if (difficulty < 1) {
      problems.push(id + ": difficulty " + difficulty + " raised to 1");
      difficulty = 1;
    } else if (difficulty > 3) {
      problems.push(id + ": difficulty " + difficulty + " lowered to 3");
      difficulty = 3;
    }

    let description = String(s.description || "").trim();
    if (description === "") {
      description = type;
    }

    steps.push({
      id: id,
      type: type,
      description: description,
      difficulty: difficulty,
      dependsOn: [],
      critical: s.critical === true,
    });
    rawDeps[id] = s.dependsOn;
  }

  if (steps.length > MAX_STEPS) {
    problems.push("kept the first " + MAX_STEPS + " of " + steps.length + " steps");
    steps.length = MAX_STEPS;
  }

  // Dependencies last, so ones pointing at dropped steps get removed too.
  const ids: string[] = [];
  for (const step of steps) {
    ids.push(step.id);
  }
  for (const step of steps) {
    const deps = rawDeps[step.id];
    if (!Array.isArray(deps)) {
      continue;
    }
    for (const dep of deps) {
      const depId = String(dep).trim();
      if (depId === step.id) {
        problems.push(step.id + ": removed dependency on itself");
      } else if (!ids.includes(depId)) {
        problems.push(step.id + ': removed dependency on missing step "' + depId + '"');
      } else if (!step.dependsOn.includes(depId)) {
        step.dependsOn.push(depId);
      }
    }
  }

  return { steps: steps, problems: problems, loop: hasLoop(steps) };
}

// Who may plan: connected agents only. The preferred planner models (PLANNERS)
// come first if the user connected them; otherwise the best connected agent
// that may do "plan" steps.
export function plannerCandidates(): Candidate[] {
  const pool = capableOf(routingCandidates(), "plan");
  const out: Candidate[] = [];
  for (const preferred of PLANNERS) {
    for (const c of pool) {
      if (c.modelId === preferred.name && !out.includes(c)) {
        out.push(c);
        break;
      }
    }
  }
  if (out.length === 0) {
    let best: Candidate | null = null;
    for (const c of pool) {
      const cheaper = best !== null && estimateCost(c, 600, 500) < estimateCost(best, 600, 500);
      if (best === null || c.quality.plan > best.quality.plan || (c.quality.plan === best.quality.plan && cheaper)) {
        best = c;
      }
    }
    if (best !== null) {
      out.push(best);
    }
  }
  return out;
}

export async function splitTask(task: string, ctx: RunContext = newRunContext()): Promise<SplitResult> {
  if (process.env.MOCK_AI === "true" && getConnectedAgents() === null) {
    return {
      steps: examplePlan(),
      usedFallback: false,
      note: "mock mode: returned the example plan",
      plannerModel: null,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
    };
  }

  const problems: string[] = []; // why earlier planners were skipped
  let tokensIn = 0;
  let tokensOut = 0;
  let cost = 0;
  let previousAttemptId: string | null = null;

  const planners = plannerCandidates();
  const invocationId = newId();
  if (planners.length === 0) {
    problems.push("no connected agent can plan");
  }

  for (let i = 0; i < planners.length; i++) {
    const planner = planners[i];
    let reply;
    try {
      reply = await callAgent(planner, "planner", PLANNER_PROMPT, "Request: " + task, "low", ctx, {
        invocationId,
        stepId: null,
        stepType: null,
        attemptNumber: i + 1,
        replacesAttemptId: previousAttemptId,
        retryReason: previousAttemptId !== null ? "error" : null,
      });
    } catch (err) {
      previousAttemptId = err instanceof AgentCallError ? err.attemptId : null;
      problems.push(planner.name + " failed (" + (err instanceof Error ? err.message : String(err)).slice(0, 80) + ")");
      continue;
    }
    previousAttemptId = reply.attemptId;
    tokensIn = tokensIn + reply.tokensIn;
    tokensOut = tokensOut + reply.tokensOut;
    cost = cost + estimateCost(planner, reply.tokensIn, reply.tokensOut);

    const parsed = extractJson(reply.text);
    if (parsed === null) {
      problems.push(planner.name + " reply was not JSON");
      continue;
    }

    const checked = validatePlan(parsed);
    if (checked.loop) {
      problems.push(planner.name + ": steps depended on each other in a loop");
      continue;
    }
    if (checked.steps.length === 0) {
      problems.push(planner.name + ": no usable steps (" + checked.problems.join("; ") + ")");
      continue;
    }

    let note = "";
    if (problems.length > 0) {
      note = problems.join("; ") + "; then ";
    }
    note = note + planner.name + " made " + checked.steps.length + " step" + (checked.steps.length === 1 ? "" : "s");
    if (checked.problems.length > 0) {
      note = note + "; fixed: " + checked.problems.join("; ");
    }
    return {
      steps: checked.steps,
      usedFallback: false,
      note: note,
      plannerModel: planner.name,
      tokensIn: tokensIn,
      tokensOut: tokensOut,
      costUsd: cost,
    };
  }

  return {
    steps: fallbackPlan(),
    usedFallback: true,
    note: problems.join("; ") + "; used the default plan",
    plannerModel: null,
    tokensIn: tokensIn,
    tokensOut: tokensOut,
    costUsd: cost,
  };
}
