// Request-local connections: concurrent runs must never share a user's agents.
import { AsyncLocalStorage } from "node:async_hooks";
import type { ConnectedAgent } from "./agents.js";
import type { Adapter, AdapterKind } from "./adapters.js";

export interface RunEnvironment {
  agents: ConnectedAgent[] | null;
  adapters: Partial<Record<AdapterKind, Adapter | null>>;
}

const environments = new AsyncLocalStorage<RunEnvironment>();

export function currentEnvironment(): RunEnvironment | undefined {
  return environments.getStore();
}

export function withEnvironment<T>(environment: RunEnvironment, action: () => T): T {
  return environments.run(environment, action);
}
