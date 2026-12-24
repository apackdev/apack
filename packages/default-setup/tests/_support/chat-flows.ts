// What the chat's flows do for what they are told, for the specs of that. Goes with `src/features/brain`.
import { ACTIONS } from '#features/brain/be/content.ts';
import { hearIn } from '#features/brain/be/run.ts';

export interface Ran {
  action: string;
  params: Record<string, unknown>;
  result?: unknown;
}

/** Notes the actions that the flows run from now on, until `stop` */
export function noteActions(): { ran: Ran[]; stop: () => void } {
  const ran: Ran[] = [];
  const before = [...ACTIONS];
  for (const [label, run] of before)
    ACTIONS.set(label, async (params, services) => {
      const entry: Ran = { action: label, params };
      ran.push(entry);
      entry.result = await run(params, services);
      return entry.result;
    });
  return { ran, stop: () => before.forEach(([label, run]) => ACTIONS.set(label, run)) };
}

/** Tells one flow that something happened, and answers what it ran for that once all of it is done */
export async function runFlow(flow: string, event: string, payload?: unknown): Promise<Ran[]> {
  const { ran, stop } = noteActions();
  try {
    await hearIn(flow, event, payload);
  } finally {
    stop();
  }
  return ran;
}
