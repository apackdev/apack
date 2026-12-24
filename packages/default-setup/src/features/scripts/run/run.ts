// Runs a script, whoever wrote it: the one place that says what a script is given and how its errors read.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ParamsSchema, ScriptScope, ScriptServices } from '@apackdev/sdk/define';
import { createLogger } from '@apackdev/sdk/events';
import { fitParams } from '../model/params.ts';
import { compileScript, withLine } from './compile.ts';

/** What can be run: a script, which is code whoever wrote it, or a kind of step that a pack adds to flows, a function of its own */
export type RunnableScript = { label: string; params: ParamsSchema } & (
  | { kind: 'action' | 'prompt'; code: string }
  | { kind: 'step'; run(scope: ScriptScope): unknown }
);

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
  script: RunnableScript,
  given: Readonly<Record<string, unknown>>,
  servicesFor: (source: string) => ScriptServices,
  { signal = new AbortController().signal, progress = () => {} }: ScriptRunOptions = {},
): Promise<unknown> {
  const { kind, label, params } = script;
  const outer = around.getStore() ?? [];
  if (outer.length >= DEEPEST)
    throw new Error(`Scripts can run each other up to ${DEEPEST} levels deep, and "${label}" is one level more: ${outer.join(' → ')}`);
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
    return await around.run([...outer, label], () => (script.kind === 'step' ? script.run : compileScript(script.code, file))(scope));
  } catch (error) {
    throw withLine(error, file);
  }
}
