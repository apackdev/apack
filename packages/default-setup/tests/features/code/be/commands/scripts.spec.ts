// An action's code and a prompt's template are edited in the code surface's tabs: opened from the entity, and saved
// back into it.
import { expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import { actionCommands, actionQueries } from '#features/actions/be/repository/index.ts';
import { promptCommands, promptQueries } from '#features/prompts/be/repository/index.ts';

it("opens an action's code, saves it back into the action, and refuses one that is not there", async () => {
  const app = await startApp({ systems: [] });
  const action = actionCommands.create({ label: 'Tick', input: {}, actionFn: 'return 1' });

  expect(await app.ask('code', { type: 'openAction', actionId: action.id })).toMatchObject({
    ok: true,
    value: { id: action.id, actionFn: 'return 1' },
  });
  expect(await app.ask('code', { type: 'saveAction', actionId: action.id, actionFn: 'return 2' })).toMatchObject({
    ok: true,
    value: { id: action.id, actionFn: 'return 2' },
  });
  expect(actionQueries.byId(action.id)?.actionFn).toBe('return 2');
  expect(await app.ask('code', { type: 'openAction', actionId: 'no-such-action' })).toMatchObject({
    ok: false,
    failure: { kind: 'not-found' },
  });
});

it("opens a prompt's template, saves it back into the prompt, and refuses one that is not there", async () => {
  const app = await startApp({ systems: [] });
  const prompt = promptCommands.create({ label: 'Greet', inputs: {}, templateFn: 'return "hi"' });

  expect(await app.ask('code', { type: 'openPrompt', promptId: prompt.id })).toMatchObject({
    ok: true,
    value: { id: prompt.id, templateFn: 'return "hi"' },
  });
  expect(await app.ask('code', { type: 'savePrompt', promptId: prompt.id, templateFn: 'return "yo"' })).toMatchObject({
    ok: true,
    value: { id: prompt.id, templateFn: 'return "yo"' },
  });
  expect(promptQueries.byId(prompt.id)?.templateFn).toBe('return "yo"');
  expect(await app.ask('code', { type: 'openPrompt', promptId: 'no-such-prompt' })).toMatchObject({
    ok: false,
    failure: { kind: 'not-found' },
  });
});
