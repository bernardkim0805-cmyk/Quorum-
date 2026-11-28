// Routing candidates come from the user's connected agents.
//
// A connected agent is one the user registered (src/features/agents/), that is
// enabled and available, and that has a working adapter. Only those can be
// picked. The static model table in models.ts is seed metadata only: it fills
// in price, speed and starting quality for a model the user connected. It
// never makes an unconnected model eligible.
//
// The field names match Bernard's RegistrationRecord
// (src/features/agents/registration.ts), so a saved record can be passed to
// fromRegistration() as is.

import { models } from "./models.js";
import type { Model, Provider, Quality, StepType } from "./models.js";
import { adapterReady } from "./adapters.js";
import type { AdapterKind } from "./adapters.js";
import { currentEnvironment } from "./runtime.js";

// Same values as registration.ts.
export type AgentProvider = "claude" | "codex" | "gemini" | "local-model" | "custom-api";
export type AccessMode = "cli-subscription" | "cli-free" | "api-key" | "local-model";

// How a candidate's dollar cost is known.
export type Pricing = "list-price" | "free-tier" | "subscription" | "local" | "unknown";

const ALL_TYPES: StepType[] = ["summarize", "research", "write", "code", "plan", "check"];
const DEFAULT_QUALITY = 3; // for a connected model the table knows nothing about
const DEFAULT_SPEED = 3;

// What the integration layer hands the engine for each user agent.
export interface ConnectedAgent {
  agentId: string; // stable, from registration
  provider: AgentProvider;
  mode: AccessMode;
  modelId: string; // e.g. "openai/gpt-oss-20b", "claude-code"
  modelVersion?: string | null;
  enabled: boolean;
  available: boolean; // false when sign-in expired, usage limit hit, server down...
  unavailableReason?: string;
  apiProvider?: Provider; // api-key mode only: which API to call ("groq" | "google" | "openai")
  capabilities?: StepType[]; // step types it may do; omitted = all of them
  quality?: Partial<Quality>; // overrides the table's starting scores
  speed?: number; // 1-5, overrides the table
}

// What pickModel, runPlan, cascade and receipt route over. The routing fields
// keep the names the engine already used (provider, name, priceIn, ...).
export interface Candidate {
  agentId: string;
  agentProvider: AgentProvider;
  mode: AccessMode;
  modelId: string;
  modelVersion: string | null;
  adapter: AdapterKind;
  apiProvider: Provider | null;
  capabilities: StepType[];

  provider: string; // account family, for "backup from a different provider first"
  name: string; // the model id; shown as `model` in StepReport
  priceIn: number; // USD per 1M tokens
  priceOut: number;
  pricing: Pricing;
  speed: number;
  free: boolean; // no per-token bill to the user
  quality: Quality;
  qualitySource: "agent" | "seed" | "default";
  tokenFactor: number; // relative token use; 1 = average. Set from a learned snapshot later.
}

export interface UnavailableAgent {
  agentId: string;
  modelId: string;
  reason: string;
}

function adapterKindFor(mode: AccessMode): AdapterKind {
  if (mode === "api-key") {
    return "api";
  }
  if (mode === "local-model") {
    return "local";
  }
  return "cli";
}

function seedFor(modelId: string): Model | null {
  for (const model of models) {
    if (model.name === modelId) {
      return model;
    }
  }
  return null;
}

// The most expensive row of the table. Unknown prices are assumed this high,
// so a model is never picked for looking cheap when we don't know its price.
function dearestPrices(): { priceIn: number; priceOut: number } {
  let best = models[0];
  for (const model of models) {
    if (model.priceIn + model.priceOut > best.priceIn + best.priceOut) {
      best = model;
    }
  }
  return { priceIn: best.priceIn, priceOut: best.priceOut };
}

export function toCandidate(agent: ConnectedAgent): Candidate {
  const seed = seedFor(agent.modelId);
  const kind = adapterKindFor(agent.mode);

  let pricing: Pricing = "unknown";
  let priceIn = 0;
  let priceOut = 0;
  if (agent.mode === "cli-subscription") {
    pricing = "subscription";
  } else if (agent.mode === "cli-free") {
    pricing = "free-tier";
  } else if (agent.mode === "local-model") {
    pricing = "local";
  } else if (seed !== null) {
    // Groq is free but stays at list price, so savings are never overstated.
    pricing = seed.free ? "free-tier" : "list-price";
    priceIn = seed.priceIn;
    priceOut = seed.priceOut;
  } else {
    const dear = dearestPrices();
    priceIn = dear.priceIn;
    priceOut = dear.priceOut;
  }

  const quality = {} as Quality;
  let qualitySource: Candidate["qualitySource"] = seed !== null ? "seed" : "default";
  for (const type of ALL_TYPES) {
    let q = seed !== null ? seed.quality[type] : DEFAULT_QUALITY;
    if (agent.quality && agent.quality[type] !== undefined) {
      q = agent.quality[type] as number;
      qualitySource = "agent";
    }
    quality[type] = q;
  }

  let family: string = agent.provider;
  if (agent.mode === "api-key" && agent.apiProvider) {
    family = agent.apiProvider;
  }

  return {
    agentId: agent.agentId,
    agentProvider: agent.provider,
    mode: agent.mode,
    modelId: agent.modelId,
    modelVersion: agent.modelVersion ?? null,
    adapter: kind,
    apiProvider: agent.apiProvider ?? null,
    capabilities: agent.capabilities === undefined ? ALL_TYPES.slice() : agent.capabilities.slice(),
    provider: family,
    name: agent.modelId,
    priceIn: priceIn,
    priceOut: priceOut,
    pricing: pricing,
    speed: agent.speed ?? (seed !== null ? seed.speed : DEFAULT_SPEED),
    free: pricing !== "list-price" && pricing !== "unknown" ? true : seed !== null && seed.free,
    quality: quality,
    qualitySource: qualitySource,
    tokenFactor: 1,
  };
}

// ---- the active agent list ----
//
// One user per process (the local app). runTask() sets the list for a run and
// puts the old one back afterwards.

let active: ConnectedAgent[] | null = null;

export function setConnectedAgents(list: ConnectedAgent[] | null): void {
  active = list === null ? null : list.slice();
}

export function getConnectedAgents(): ConnectedAgent[] | null {
  const environment = currentEnvironment();
  const list = environment ? environment.agents : active;
  return list === null ? null : structuredClone(list);
}

// Mock fixtures: every table row as an API agent. Used only in mock mode when
// no agents were set, so tests and teammates on MOCK_AI=true keep working.
// PROVIDERS still narrows the fixtures.
export function fixtureAgents(): ConnectedAgent[] {
  const allowed = (process.env.PROVIDERS || "google,openai,groq").split(",").map((p) => p.trim().toLowerCase());
  const out: ConnectedAgent[] = [];
  for (const model of models) {
    if (!allowed.includes(model.provider)) {
      continue;
    }
    out.push({
      agentId: "fixture:" + model.name,
      provider: model.provider === "google" ? "gemini" : model.provider === "openai" ? "codex" : "custom-api",
      mode: "api-key",
      modelId: model.name,
      apiProvider: model.provider,
      enabled: true,
      available: true,
    });
  }
  return out;
}

const KEY_NAMES: Record<Provider, string> = {
  groq: "GROQ_API_KEY",
  google: "GEMINI_API_KEY",
  openai: "OPENAI_API_KEY",
};

export function apiKeyName(provider: Provider): string {
  return KEY_NAMES[provider];
}

// Explicit opt-in: turns the API keys in this machine's .env into connected
// API agents (one per table model whose key is set and whose provider is in
// PROVIDERS). Nothing calls this behind your back; the caller passes the result
// to runTask(..., { agents }).
export function agentsFromEnv(): ConnectedAgent[] {
  const out: ConnectedAgent[] = [];
  for (const agent of fixtureAgents()) {
    const key = process.env[KEY_NAMES[agent.apiProvider as Provider]];
    if (!key) {
      continue;
    }
    out.push({ ...agent, agentId: "env:" + agent.modelId });
  }
  return out;
}

// From a saved registration plus what the engine needs to route it.
export function fromRegistration(
  record: { agentId: string; provider: AgentProvider; mode: AccessMode },
  details: {
    modelId: string;
    modelVersion?: string | null;
    apiProvider?: Provider;
    capabilities?: StepType[];
    available?: boolean;
    unavailableReason?: string;
    enabled?: boolean;
  }
): ConnectedAgent {
  return {
    agentId: record.agentId,
    provider: record.provider,
    mode: record.mode,
    modelId: details.modelId,
    modelVersion: details.modelVersion ?? null,
    apiProvider: details.apiProvider,
    capabilities: details.capabilities,
    enabled: details.enabled !== false,
    available: details.available !== false,
    unavailableReason: details.unavailableReason,
  };
}

function sourceAgents(): ConnectedAgent[] {
  const environment = currentEnvironment();
  const list = environment ? environment.agents : active;
  if (list !== null) {
    return list;
  }
  if (process.env.MOCK_AI === "true") {
    return fixtureAgents();
  }
  return []; // real mode with nothing connected: nothing is eligible
}

// Why an agent can't be routed to right now, or null if it can.
function whyUnavailable(agent: ConnectedAgent, candidate: Candidate): string | null {
  if (!agent.enabled) {
    return "switched off by the user";
  }
  if (!agent.available) {
    return agent.unavailableReason || "not available right now";
  }
  const ready = adapterReady(candidate);
  if (ready !== null) {
    return ready;
  }
  if (process.env.FREE_ONLY === "true" && !candidate.free) {
    return "FREE_ONLY=true and this agent bills per token";
  }
  return null;
}

// The candidates the engine may route to.
export function routingCandidates(): Candidate[] {
  const out: Candidate[] = [];
  for (const agent of sourceAgents()) {
    const candidate = toCandidate(agent);
    if (whyUnavailable(agent, candidate) === null) {
      out.push(candidate);
    }
  }
  return out;
}

// Connected agents that were left out, and why. Shown to the user.
export function unavailableAgents(): UnavailableAgent[] {
  const out: UnavailableAgent[] = [];
  const list = sourceAgents();
  if (list.length === 0 && process.env.MOCK_AI !== "true") {
    out.push({ agentId: "-", modelId: "-", reason: "no agents are connected; pass them to runTask(..., { agents })" });
  }
  for (const agent of list) {
    const reason = whyUnavailable(agent, toCandidate(agent));
    if (reason !== null) {
      out.push({ agentId: agent.agentId, modelId: agent.modelId, reason: reason });
    }
  }
  return out;
}

// Candidates that may do this kind of step.
export function capableOf(pool: Candidate[], type: StepType): Candidate[] {
  const out: Candidate[] = [];
  for (const c of pool) {
    if (c.capabilities.includes(type)) {
      out.push(c);
    }
  }
  return out;
}
