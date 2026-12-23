// Runs a script, whoever wrote it: the one place that says what a script is given and how its errors read.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ParamsSchema, ScriptScope, ScriptServices } from '@apackdev/sdk/define';
import { createLogger } from '@apackdev/sdk/logger';
import { fitParams } from '../model/params.ts';
import { compileScript, withLine } from './compile.ts';

/** A script ready to run: one that a pack ships as it wrote it, or the code of a user's */
export interface RunnableScript {
  /** A step that a pack adds to flows is run as a script is */
  kind: 'action' | 'prompt' | 'step';
  label: string;
  params: ParamsSchema;
  /** What a pack ships, while no user has changed it, or else the code to compile */
  run: string | ((scope: ScriptScope) => unknown);
}

/** What whoever runs a script may hand it beside its params */
export interface ScriptRunOptions {
  signal?: AbortSignal;
  progress?: (text: string) => void;
}

/** How deep scripts may run each other, so one that runs itself ends with an error rather than never */
const DEEPEST = 10;

/** The scripts around the code that is running, the outermost first */
const around = new AsyncLocalStorage<readonly string[]>();

/** Runs a script with what was given, made to fit what it takes. `servicesFor` answers its services, which name it in the app's log */
export async function runScript(
  { kind, label, params, run }: RunnableScript,
  given: Readonly<Record<string, unknown>>,
  servicesFor: (source: string) => ScriptServices,
  { signal = new AbortController().signal, progress = () => {} }: ScriptRunOptions = {},
): Promise<unknown> {
  const outer = around.getStore() ?? [];
  if (outer.length >= DEEPEST)
    throw new Error(`Scripts can run each other ${DEEPEST} deep, and "${label}" is one more: ${outer.join(' → ')}`);
  const source = `${kind}:${label}`;
  const scope: ScriptScope = {
    params: fitParams(params, given),
    services: servicesFor(source),
    signal,
    progress: (text) => progress(String(text)),
    log: createLogger(source),
  };
  const file = `scripts/${label}.js`;
  try {
    return await around.run([...outer, label], () => (typeof run === 'string' ? compileScript(run, file) : run)(scope));
  } catch (error) {
    throw withLine(error, file);
  }
}
