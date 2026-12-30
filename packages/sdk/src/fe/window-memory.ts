// What a window keeps for as long as it is open. A reconnect restarts every surface and mounts its components again, and
// what a person typed or had open must not go with them. What was typed is kept for longer (`window-drafts.ts`).
import { boundFeHost } from '../runtime/fe-host.ts';

/** By the host each window bound, so a test that binds another starts with nothing */
const memories = new WeakMap<object, Map<string, unknown>>();

/** This window's memory, by name */
export function windowMemory(): Map<string, unknown> {
  const host = boundFeHost();
  let memory = memories.get(host);
  if (!memory) memories.set(host, (memory = new Map()));
  return memory;
}
