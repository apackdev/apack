// An action's code and a prompt's template are edited in the code surface's tabs: read from the row, and saved back into it.
import { expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import { actionCommands, actionQueries } from '#features/actions/be/repository/index.ts';
import { promptCommands, promptQueries } from '#features/prompts/be/repository/index.ts';

it('reads the code of an action or a prompt, saves it back into the row, and refuses what is not there', async () => {
  const app = await startApp({ systems: [] });
  const action = actionCommands.create({ label: 'Tick', input: {}, actionFn: 'return 1' });
  const prompt = promptCommands.create({ label: 'Greet', inputs: {}, templateFn: 'return "hi"' });

  for (const [script, name, code] of [
    [{ of: 'action', id: action.id }, 'Tick', 'return 1'],
    [{ of: 'prompt', id: prompt.id }, 'Greet', 'return "hi"'],
  ] as const) {
    expect(await app.ask('code', 'readScript', script)).toEqual({ ok: true, value: { name, code, params: {} } });
    expect(await app.ask('code', 'saveScript', { ...script, code: `${code} + 1` })).toMatchObject({ ok: true });
  }

  expect(actionQueries.byId(action.id)?.actionFn).toBe('return 1 + 1');
  expect(promptQueries.byId(prompt.id)?.templateFn).toBe('return "hi" + 1');
  for (const of of ['action', 'prompt'] as const) {
    expect(await app.ask('code', 'readScript', { of, id: 'gone' })).toMatchObject({ ok: false, failure: { kind: 'not-found' } });
    expect(await app.ask('code', 'saveScript', { of, id: 'gone', code: '' })).toMatchObject({
      ok: false,
      failure: { kind: 'not-found' },
    });
  }
});
