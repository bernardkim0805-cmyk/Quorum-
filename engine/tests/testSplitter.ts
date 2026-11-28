// Tests for the splitter. Run with: npm run test:split
//
// Part 1 is offline: feeds messy replies straight into the checker.
// Part 2 (only with RUN_REAL=true) makes 3 real planner calls through the
// agents connected from this machine's .env (one simple task, two teaching).

import "dotenv/config";
import { splitTask, extractJson, validatePlan, hasLoop, fallbackPlan, examplePlan } from "../src/splitter.js";
import type { Step } from "../src/types.js";
import { fixtureAgents, setConnectedAgents, agentsFromEnv } from "../src/agents.js";
import { setAdapter } from "../src/adapters.js";

const REAL = process.env.RUN_REAL === "true";

let failures = 0;
let warnings = 0;

function check(name: string, ok: boolean, detail: string) {
  if (ok) {
    console.log("PASS  " + name + (detail ? "  " + detail : ""));
  } else {
    console.log("FAIL  " + name + (detail ? "  " + detail : ""));
    failures = failures + 1;
  }
}

// For things the model decides: worth seeing, not a code bug.
function warn(name: string, ok: boolean, detail: string) {
  if (ok) {
    console.log("OK    " + name + (detail ? "  " + detail : ""));
  } else {
    console.log("WARN  " + name + (detail ? "  " + detail : ""));
    warnings = warnings + 1;
  }
}

function showPlan(steps: Step[]) {
  for (const s of steps) {
    const deps = s.dependsOn.length > 0 ? " <- " + s.dependsOn.join(",") : "";
    const tag = s.critical ? " CRITICAL" : "";
    console.log("        " + s.id + " " + s.type + " d" + s.difficulty + deps + tag + "  " + s.description.slice(0, 70));
  }
}

function step(id: string, type: string, difficulty: unknown, dependsOn: unknown[]): Record<string, unknown> {
  return { id: id, type: type, description: "do " + type, difficulty: difficulty, dependsOn: dependsOn, critical: false };
}

async function main() {
  console.log("--- offline safety checks ---");

  // JSON buried in chatter and code fences
  const messy = 'Sure! Here is the plan:\n```json\n{"steps": [{"id":"s1","type":"write","description":"x","difficulty":1,"dependsOn":[]}]}\n```\nHope that helps.';
  const found = extractJson(messy) as { steps: unknown[] } | null;
  check("pulls JSON out of chatter + fences", found !== null && Array.isArray(found.steps), "");
  check("bare array also accepted", validatePlan(extractJson('[{"id":"s1","type":"code","difficulty":2}]')).steps.length === 1, "");
  check("garbage reply -> null", extractJson("I can't help with that.") === null, "");
  check("no steps key -> no steps", validatePlan({ plan: [] }).steps.length === 0, "");

  // bad types
  const badType = validatePlan({ steps: [step("s1", "write", 1, []), step("s2", "quiz", 1, []), step("s3", "CHECK", 2, [])] });
  check("unknown type dropped", badType.steps.length === 2, badType.problems.join("; "));
  check("type is case-insensitive", badType.steps[1].type === "check", "");

  // duplicate ids
  const dupes = validatePlan({ steps: [step("s1", "write", 1, []), step("s1", "check", 1, [])] });
  check("duplicate id dropped", dupes.steps.length === 1 && dupes.steps[0].type === "write", "");

  // difficulty fixes
  const diff = validatePlan({ steps: [step("a", "write", 7, []), step("b", "write", 0, []), step("c", "write", "hard", []), step("d", "write", 2.4, [])] });
  const d = diff.steps.map((s) => s.difficulty).join(",");
  check("difficulty fixed: 7->3, 0->1, 'hard'->3, 2.4->2", d === "3,1,3,2", "got " + d);

  // dependencies
  const deps = validatePlan({ steps: [step("s1", "summarize", 1, ["s1"]), step("s2", "write", 2, ["s1", "s9", "s1"])] });
  check("self dependency removed", deps.steps[0].dependsOn.length === 0, "");
  check("missing + repeated dependency removed", deps.steps[1].dependsOn.join(",") === "s1", "got " + deps.steps[1].dependsOn.join(","));
  const droppedDep = validatePlan({ steps: [step("s1", "quiz", 1, []), step("s2", "write", 2, ["s1"])] });
  check("dependency on a dropped step removed", droppedDep.steps[0].dependsOn.length === 0, "");

  // loops
  const loop = validatePlan({ steps: [step("s1", "write", 1, ["s3"]), step("s2", "write", 1, ["s1"]), step("s3", "check", 1, ["s2"])] });
  check("loop detected", loop.loop === true, "");
  check("diamond (s1 -> s2,s3 -> s4) is not a loop", hasLoop(examplePlan()) === false, "");

  // too many steps
  const many: Record<string, unknown>[] = [];
  for (let i = 1; i <= 8; i++) {
    many.push(step("s" + i, "write", 1, []));
  }
  check("more than 6 steps cut to 6", validatePlan({ steps: many }).steps.length === 6, "");

  // fallback plan is sane
  const fb = fallbackPlan();
  check(
    "fallback = summarize -> (write, plan) -> check(critical)",
    fb.map((s) => s.type).join(",") === "summarize,write,plan,check" &&
      fb[1].dependsOn.join(",") === "s1" &&
      fb[2].dependsOn.join(",") === "s1" &&
      fb[3].critical &&
      !hasLoop(fb),
    ""
  );

  // mock mode
  process.env.MOCK_AI = "true";
  const mock = await splitTask("anything");
  check("mock returns the example plan, no tokens", mock.steps.length === 4 && !mock.usedFallback && mock.tokensIn === 0, mock.note);
  process.env.MOCK_AI = "false";

  // both planners fail: a plugged API adapter that always errors (no network)
  setConnectedAgents(fixtureAgents().filter((a) => a.modelId === "qwen/qwen3.8-27b" || a.modelId === "gemini-4-hydrogen"));
  setAdapter("api", {
    kind: "api",
    async call() {
      return { status: "failed", text: "", inputTokens: null, outputTokens: null, usageProvenance: "unavailable", failureCategory: "rate_limited", retryable: true, httpStatus: 429 };
    },
  });
  const dead = await splitTask("anything");
  setAdapter("api", undefined);
  setConnectedAgents(null);
  check(
    "both planners fail -> default plan, note names both",
    dead.usedFallback && dead.plannerModel === null && dead.note.includes("qwen/qwen3.8-27b failed") && dead.note.includes("gemini-4-hydrogen failed"),
    dead.note.slice(0, 120)
  );

  console.log("");
  if (!REAL) {
    console.log("SKIP  real planner calls (set RUN_REAL=true)");
  } else {
  setConnectedAgents(agentsFromEnv()); // explicit: the keys in this machine's .env
  console.log("--- real planner calls (qwen/qwen3.8-27b on Groq, gemini-4-hydrogen as backup) ---");

  const tasks = [
    { label: "simple", text: "What is 15% of 80?" },
    { label: "teaching", text: "I don't understand how to solve quadratic equations by factoring. Teach me and then quiz me." },
    { label: "teaching", text: "I'm stuck on my history essay about the causes of World War 1. Help me understand the causes - don't write the essay for me." },
  ];

  // Run all three at once; print in order.
  const started = Date.now();
  const promises = [];
  for (const t of tasks) {
    promises.push(splitTask(t.text));
  }
  const results = await Promise.all(promises);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);

  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    const r = results[i];
    console.log("");
    console.log('[' + t.label + '] "' + t.text + '"');
    console.log("        planner: " + (r.plannerModel || "none") + "  $" + r.costUsd.toFixed(5) + "  (in=" + r.tokensIn + " out=" + r.tokensOut + ")");
    console.log("        " + r.note);
    showPlan(r.steps);

    check(t.label + ": planner reply was usable", !r.usedFallback, "");
    check(t.label + ": plan has no loop", !hasLoop(r.steps), "");
    if (t.label === "simple") {
      warn("simple: 1 step", r.steps.length === 1, "got " + r.steps.length);
    } else {
      const last = r.steps[r.steps.length - 1];
      warn(t.label + ": 3+ steps end in a critical check", r.steps.length < 3 || (last.type === "check" && last.critical), "");
      let parallel = false;
      for (const s of r.steps) {
        for (const other of r.steps) {
          if (s.id < other.id && s.dependsOn.join(",") === other.dependsOn.join(",") && s.type !== "check" && other.type !== "check") {
            parallel = true;
          }
        }
      }
      warn(t.label + ": some steps can run in parallel", parallel, "");
    }
  }
  console.log("");
  console.log("3 planner calls took " + seconds + "s in parallel");
  }

  console.log("");
  if (failures > 0) {
    console.log(failures + " test(s) failed, " + warnings + " warning(s)");
    process.exit(1);
  }
  console.log("all splitter tests passed, " + warnings + " warning(s)");
}

main();
