// Runs the flows of `src/content/flows`: each hears of what happens from when it is started until it ends itself.
import { AsyncLocalStorage } from 'node:async_hooks';
import { reportError } from '@apackdev/sdk/logger';
import { extractValueByPath } from '@apackdev/sdk/utils';
import claudeCode from '../../../content/flows/claude-code-flow.ts';
import codex from '../../../content/flows/codex-flow.ts';
import commands from '../../../content/flows/command-listener-flow.ts';
import onboarding from '../../../content/flows/onboarding-flow.ts';
import root from '../../../content/flows/root-flow.ts';
import { servicesForAction, type Services } from '../../../replaced/services.ts';
import { ACTIONS, PROMPTS } from './content.ts';
import { START, type FlowDSL, type Step, type Track } from './words.ts';

const FLOWS: FlowDSL = { ...root, ...claudeCode, ...codex, ...commands, ...onboarding };

/** What a step reads: `$.event.data.payload.threadId`, `$.steps[label=route-response].result.threadId`, `$.lastStep.result.needed` */
interface Told {
  /** The flows that were started when it happened: those of data that has been replaced since do nothing more */
  among: Set<string>;
  event: { type: string; data: { payload: unknown } };
  steps: { label?: string; result: unknown }[];
  lastStep?: { result: unknown };
}

let started = new Set<string>();
/** An action is no part of the handler that was told of what it answers: it writes in units of its own */
const apart = AsyncLocalStorage.snapshot();

export const action = {
  executeIfFound: async (label: string, params: Record<string, unknown> = {}): Promise<unknown> =>
    ACTIONS.get(label)?.(params, servicesForAction(label) as Services),
};
export const prompt = { usePrompt: (label: string, _inputs: object): string | undefined => PROMPTS.get(label)?.() };

/** Starts the flow that starts the others, and ends what was started before */
export function start(): void {
  stop();
  startFlow('Root Flow');
}
export function stop(): void {
  started = new Set();
}

export function hear(type: string, payload?: unknown): void {
  for (const name of [...started]) void hearIn(name, type, payload);
}

function startFlow(name: string): void {
  if (started.has(name)) return;
  started.add(name);
  void hearIn(name, START);
}

/** Runs what a flow has for this. Settles once all of it is done */
export async function hearIn(name: string, type: string, payload?: unknown): Promise<void> {
  const tracks = (FLOWS[name] ?? []).flatMap((listener) => (listener.event === type ? listener.tracks : []));
  await Promise.all(
    tracks.map((track) => {
      const told: Told = { among: started, event: { type, data: { payload } }, steps: [] };
      return apart(() => runTrack(name, track, told)).catch((error: unknown) => reportError({ source: 'chat', operation: name, error }));
    }),
  );
}

async function runTrack(name: string, track: Track, told: Told): Promise<void> {
  // Not before whoever told of it is done
  await Promise.resolve();
  for (const step of track) {
    if (told.among !== started || !started.has(name)) return;
    await runStep(name, step, told);
  }
}

async function runStep(name: string, step: Step, told: Told): Promise<void> {
  switch (step.type) {
    case 'action': {
      const params = Object.fromEntries(Object.entries(step.map ?? {}).map(([field, from]) => [field, valueOf(from, told)]));
      const result = await action.executeIfFound(step.action, params);
      told.lastStep = { result };
      told.steps.push({ label: step.label ?? step.action, result });
      return;
    }
    case 'branch':
      return runTrack(name, step.branches.find((branch) => isMet(branch.if, told))?.steps ?? step.else ?? [], told);
    case 'subflow':
      return startFlow(step.flow);
    case 'kill':
      started.delete(name);
  }
}

const valueOf = (written: string, told: Told): unknown => (written.startsWith('$.') ? extractValueByPath(told, written) : written);

/** `$.path`, `$.path == value` or `$.path starts_with 'text'` */
function isMet(condition: string, told: Told): boolean {
  const [path, sign, ...rest] = condition.split(' ');
  const value = valueOf(path!, told);
  if (sign === undefined) return Boolean(value);
  const compared = rest.join(' ').replaceAll("'", '');
  return sign === 'starts_with' ? String(value).startsWith(compared) : String(value) === compared;
}
