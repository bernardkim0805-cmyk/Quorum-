// The model table.
//
// Prices are USD per 1,000,000 tokens, checked 2026-11-27.
// Quality scores are 1-5 per step type and are starting estimates from
// benchmarks; Bernard's efficiency checker updates them from step reports.
//
// Speed is 1-5, 5 = fastest. Groq models are free (rate limited instead:
// about 30 requests/min and 1,000/day per model).

import "dotenv/config";

export type StepType =
  | "summarize"
  | "research"
  | "write"
  | "code"
  | "plan"
  | "check";

export type Provider = "groq" | "google" | "openai";

export type Quality = Record<StepType, number>;

export interface Model {
  provider: Provider;
  name: string;
  priceIn: number; // USD per 1M input tokens
  priceOut: number; // USD per 1M output tokens
  speed: number; // 1-5
  free: boolean;
  quality: Quality;
}

// Keeps the rows below short. Order: summarize, research, write, code, plan, check.
function q(
  summarize: number,
  research: number,
  write: number,
  code: number,
  plan: number,
  check: number
): Quality {
  return { summarize, research, write, code, plan, check };
}

// Date the prices below were checked.
export const PRICES_CHECKED = "2026-11-27";

export const models: Model[] = [
  // Groq - free, fast, OpenAI-compatible API
  {
    provider: "groq",
    name: "openai/gpt-oss-20b",
    priceIn: 0.075,
    priceOut: 0.3,
    speed: 5,
    free: true,
    quality: q(3, 2, 2, 2, 3, 2),
  },
  {
    provider: "groq",
    name: "openai/gpt-oss-120b",
    priceIn: 0.15,
    priceOut: 0.6,
    speed: 5,
    free: true,
    quality: q(4, 3, 3, 3, 3, 3),
  },
  {
    provider: "groq",
    name: "qwen/qwen3.8-27b",
    priceIn: 0.8,
    priceOut: 4.0,
    speed: 4,
    free: true,
    quality: q(4, 3, 3, 4, 4, 3),
  },

  // Google - billing on
  {
    provider: "google",
    name: "gemini-4-hydrogen",
    priceIn: 1.5,
    priceOut: 7.5,
    speed: 2, // was 5; measured 4.5 s typical, 36-60+ s spikes on 2026-11-28
    free: false,
    quality: q(4, 4, 4, 4, 4, 4),
  },
  {
    provider: "google",
    name: "gemini-4-neon",
    priceIn: 3.0,
    priceOut: 15.0,
    speed: 3,
    free: false,
    quality: q(5, 5, 5, 5, 5, 5),
  },

  // OpenAI - $5 prepaid, used as backups. gpt-6.2-astra is the price baseline,
  // so keep it in the table even when it is switched off.
  {
    provider: "openai",
    name: "gpt-6-luna",
    priceIn: 0.1,
    priceOut: 0.5,
    speed: 4,
    free: false,
    quality: q(4, 2, 3, 3, 3, 2),
  },
  {
    provider: "openai",
    name: "gpt-6.1-terra",
    priceIn: 1.0,
    priceOut: 5.0,
    speed: 2,
    free: false,
    quality: q(4, 3, 4, 4, 4, 3),
  },
  {
    provider: "openai",
    name: "gpt-6.2-astra",
    priceIn: 8.0,
    priceOut: 40.0,
    speed: 1,
    free: false,
    quality: q(5, 5, 5, 5, 5, 5),
  },
];

// The lowest quality a model needs for a step type before difficulty is added.
export const minQuality: Record<StepType, number> = {
  summarize: 3,
  research: 4,
  write: 4,
  code: 4,
  plan: 3,
  check: 4,
};

// Rough output size per step type, used for cost estimates.
// Includes thinking tokens.
export const expectedOutputTokens: Record<StepType, number> = {
  summarize: 1000,
  research: 2000,
  write: 1500,
  code: 2000,
  plan: 800,
  check: 1000,
};

// The models the engine is allowed to call right now, from PROVIDERS and
// FREE_ONLY in .env. The full `models` table is still used for the price
// baseline, so read that one when you need every row.
export function enabledModels(): Model[] {
  const providersEnv = process.env.PROVIDERS || "google,openai,groq";
  const allowed: string[] = [];
  for (const part of providersEnv.split(",")) {
    const name = part.trim().toLowerCase();
    if (name.length > 0) {
      allowed.push(name);
    }
  }

  const freeOnly = process.env.FREE_ONLY === "true";

  const out: Model[] = [];
  for (const model of models) {
    if (!allowed.includes(model.provider)) {
      continue;
    }
    if (freeOnly && !model.free) {
      continue;
    }
    out.push(model);
  }
  return out;
}
