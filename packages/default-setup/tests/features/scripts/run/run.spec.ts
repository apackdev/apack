import type { ScriptServices } from '@apackdev/sdk/define';
import { number, paramsSchema, text } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { NO_PARAMS } from '#features/scripts/model/params.ts';
import { runScript, type RunnableScript, type ScriptRunOptions } from '#features/scripts/run/run.ts';

const script = (run: RunnableScript['run'], more: Partial<RunnableScript> = {}): RunnableScript => ({
  kind: 'action',
  label: 'Mine',
  params: NO_PARAMS,
  run,
  ...more,
});

/** Services that hold nothing but what a test gives them */
const run = (it: RunnableScript, given: Record<string, unknown> = {}, services: object = {}, options?: ScriptRunOptions) =>
  runScript(it, given, () => services as ScriptServices, options);

describe('running a script', () => {
  it('hands it its params, made to fit, and answers what it answers', async () => {
    const params = paramsSchema({ n: number(), word: text({ default: 'times' }) });
    expect(await run(script('return `${params.n + 1} ${params.word}`;', { params }), { n: '4' })).toBe('5 times');
    await expect(run(script('return 1;', { params }))).rejects.toThrow('"N" is needed');
  });

  it('gives it services that know who asks', async () => {
    const asked: string[] = [];
    await runScript(script('return 1;', { kind: 'prompt', label: 'Ask' }), {}, (source) => {
      asked.push(source);
      return {} as ScriptServices;
    });
    expect(asked).toEqual(['prompt:Ask']);
  });

  it('runs the function a pack ships as well as code', async () => {
    expect(
      await run(
        script(({ params }) => ['shipped', params]),
        { a: 1 },
      ),
    ).toEqual(['shipped', { a: 1 }]);
  });

  it('tells how far it is, and hears when it should stop', async () => {
    const said: string[] = [];
    const stop = new AbortController();
    const waiting = run(
      script(`progress('Waiting'); progress(2);
        await new Promise((resolve) => signal.addEventListener('abort', resolve));
        return 'stopped';`),
      {},
      {},
      { signal: stop.signal, progress: (text) => said.push(text) },
    );
    expect(said).toEqual(['Waiting', '2']);
    stop.abort();
    expect(await waiting).toBe('stopped');
  });

  it('says what went wrong, and on which line of the script', async () => {
    await expect(run(script('const a = 1;\nreturn a.b.c;'))).rejects.toThrow("Cannot read properties of undefined (reading 'c') (line 2)");
  });
});

it('a script that runs itself ends, naming how it got there', async () => {
  let runs = 0;
  const services = { again: () => run(itself, {}, services) };
  const itself = script(({ services: given }) => {
    runs++;
    return (given as unknown as typeof services).again();
  });
  await expect(run(itself, {}, services)).rejects.toThrow('Scripts can run each other 10 deep, and "Mine" is one more: Mine → Mine');
  expect(runs).toBe(10);
  // The next one begins again from nothing
  expect(await run(script('return 1;'))).toBe(1);
});
