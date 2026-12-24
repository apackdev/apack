// What scripts call as `services.agents`.
import { askOnce } from './be/one-off.ts';

export const agents = {
  /**
   * A short answer from the agent that is chosen for those (Settings, Coding agents), outside any thread. It has no tools: it
   * knows only what it is told here. `const text = await services.agents.ask('Sum this up: …', { signal })`
   */
  ask: (text: string, { system = '', signal }: { system?: string; signal?: AbortSignal } = {}): Promise<string> =>
    askOnce({ system, text, signal }),
};
