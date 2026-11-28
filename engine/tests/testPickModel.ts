// Tests for pickModel. Run with: npm run test:pick
// No API calls.

import "dotenv/config";
import { pickModel, getBaselineModel, countTokens, estimateCost } from "../src/pickModel.js";
import type { Step, Weights } from "../src/types.js";

// Pin the providers so the output is the same whatever .env says.
const envProviders = process.env.PROVIDERS;
process.env.PROVIDERS = "google,openai,groq";
process.env.FREE_ONLY = "false";
// No API calls here: route over the mock fixtures (every table row as a connected agent).
process.env.MOCK_AI = "true";

let failures = 0;

function check(name: string, ok: boolean, detail: string) {
  if (ok) {
    console.log("PASS  " + name + (detail ? "  " + detail : ""));
  } else {
    console.log("FAIL  " + name + (detail ? "  " + detail : ""));
    failures = failures + 1;
  }
}

function pad(text: string, width: number): string {
  while (text.length < width) {
    text = text + " ";
  }
  return text;
}

function money(usd: number): string {
  return "$" + usd.toFixed(5);
}

// A realistic input: the student's task plus some captured work (~2,400 chars).
const studentWork =
  "Student is working on a Year 10 chemistry worksheet about balancing equations. " +
  "They wrote: 'H2 + O2 -> H2O' and are not sure why the teacher marked it wrong. ";
let inputText = "Task: help me understand why my equation is wrong and test me on it.\n\n";
for (let i = 0; i < 15; i++) {
  inputText = inputText + studentWork;
}

const steps: Step[] = [
  { id: "s1", type: "summarize", description: "Pull out the key rules", difficulty: 1, dependsOn: [], critical: false },
  { id: "s2", type: "research", description: "Find the relevant facts", difficulty: 2, dependsOn: [], critical: false },
  { id: "s3", type: "write", description: "Explain step by step", difficulty: 3, dependsOn: ["s1", "s2"], critical: false },
  { id: "s4", type: "check", description: "Check the explanation", difficulty: 2, dependsOn: ["s3"], critical: true },
];

const settings: { name: string; weights: Weights }[] = [
  { name: "Cheap", weights: { quality: 0.2, cost: 0.7, speed: 0.1 } },
  { name: "Balanced", weights: { quality: 0.4, cost: 0.4, speed: 0.2 } },
  { name: "Best", weights: { quality: 0.8, cost: 0.1, speed: 0.1 } },
];

const baseline = getBaselineModel();
console.log("baseline model: " + baseline.name);
console.log("input: " + inputText.length + " chars = " + countTokens(inputText) + " tokens (estimate)");
console.log("");

// Which model each setting picked for each step, to compare the settings.
const picks: Record<string, string> = {};

for (const setting of settings) {
  const w = setting.weights;
  console.log("=== " + setting.name + "  (quality " + w.quality + ", cost " + w.cost + ", speed " + w.speed + ") ===");
  console.log(pad("step", 16) + pad("model", 22) + pad("q / bar", 10) + pad("cost", 12) + "astra");

  let total = 0;
  const names: string[] = [];
  let baselineTotal = 0;
  let criticalQ = 0;
  let allMetBar = true;

  for (const step of steps) {
    const choice = pickModel(step, inputText, w);
    names.push(choice.model.name);
    total = total + choice.estCostUsd;
    baselineTotal = baselineTotal + choice.baselineCostUsd;
    if (step.critical) {
      criticalQ = choice.quality;
    }
    if (!choice.metBar) {
      allMetBar = false;
    }
    const label = step.id + " " + step.type + (step.critical ? "*" : " d" + step.difficulty);
    console.log(
      pad(label, 16) +
      pad(choice.model.name, 22) +
      pad(choice.quality + " / " + choice.needed, 10) +
      pad(money(choice.estCostUsd), 12) +
      money(choice.baselineCostUsd)
    );
  }

  const savedPct = ((baselineTotal - total) / baselineTotal) * 100;
  console.log("total " + money(total) + "   baseline " + money(baselineTotal) + "   saved " + savedPct.toFixed(1) + "%");
  check(setting.name + ": final check gets quality 5", criticalQ === 5, "");
  check(setting.name + ": every step clears its bar", allMetBar, "");
  check(setting.name + ": cheaper than baseline", total < baselineTotal, "");
  picks[setting.name] = names.join(",");
  console.log("");
}

// The settings must actually change the plan.
check("Cheap and Balanced pick different plans", picks.Cheap !== picks.Balanced, "");
check("Balanced and Best pick different plans", picks.Balanced !== picks.Best, "");
check("Cheap and Best pick different plans", picks.Cheap !== picks.Best, "");
console.log("");

// One full reason, so you can see what the UI will show.
const sample = pickModel(steps[2], inputText, settings[1].weights);
console.log("sample reason (s3, Balanced):");
console.log("  " + sample.reason);
console.log("");

// --- the bar ---
const easy: Step = { id: "x", type: "summarize", description: "", difficulty: 1, dependsOn: [], critical: false };
const plainBar = pickModel(easy, "hi", { quality: 0.4, cost: 0.4, speed: 0.2 }).needed;
const strictBar = pickModel(easy, "hi", { quality: 0.8, cost: 0.1, speed: 0.1 }).needed;
check("bar: summarize d1 = 3 + (1-2) = 2", plainBar === 2, "got " + plainBar);
check("bar: quality weight > 0.6 adds 1", strictBar === 3, "got " + strictBar);

// --- nobody good enough: free models only, critical check needs 5 ---
process.env.FREE_ONLY = "true";
const fallback = pickModel(steps[3], inputText, settings[1].weights);
check("fallback: metBar is false", fallback.metBar === false, "");
check("fallback: still returns a model", fallback.model.free === true, fallback.model.name + " q" + fallback.quality);
check("fallback: reason says so", fallback.reason.includes("no connected agent"), "");
console.log("  " + fallback.reason);
process.env.FREE_ONLY = "false";

// --- cost maths ---
const oneMillion = estimateCost(baseline, 1000000, 1000000);
check("estimateCost: 1M in + 1M out on astra = $48", Math.abs(oneMillion - 48) < 0.000001, money(oneMillion));
check("countTokens: 8 chars = 2 tokens", countTokens("abcdefgh") === 2, "");

// --- what your current .env would pick ---
console.log("");
console.log("with your .env (PROVIDERS=" + envProviders + "), Balanced:");
if (envProviders === undefined) {
  delete process.env.PROVIDERS;
} else {
  process.env.PROVIDERS = envProviders;
}
for (const step of steps) {
  const choice = pickModel(step, inputText, settings[1].weights);
  console.log("  " + pad(step.id + " " + step.type, 14) + choice.model.name);
}

console.log("");
if (failures > 0) {
  console.log(failures + " test(s) failed");
  process.exit(1);
}
console.log("all pickModel tests passed");
