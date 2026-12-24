// The code of actions and prompts in tabs: each is read and saved by its own tab, several at once, so each answer is its
// own tab's.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakePrompts, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { startCode, type CodeSurface } from '../_support/code-surface.ts';

vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: { dispose: vi.fn(), syncProcesses: vi.fn(), disposeAll: vi.fn(), setCopyOnSelect: vi.fn(), setViewSettings: vi.fn() },
}));

let h: CodeSurface;
let prompts: ReturnType<typeof fakePrompts>;
beforeEach(async () => {
  localStorage.clear();
  prompts = fakePrompts();
  startFeTestRuntime({ prompts });
  h = await startCode();
});
afterEach(() => {
  h.stop();
  stopFeTestRuntime();
});

const readOf = (id: string) => h.asksOf('readScript').findLast(({ event }) => event.id === id)!;

it('are read each by its own tab, whichever answer comes first', async () => {
  h.send({ type: 'codeActions.OPEN_ACTION', actionId: 'Action-1' });
  h.send({ type: 'codePrompts.OPEN_PROMPT', promptId: 'Prompt-1' });
  expect(h.asksOf('readScript').map(({ event: { of, id } }) => [of, id])).toEqual([
    ['action', 'Action-1'],
    ['prompt', 'Prompt-1'],
  ]);

  await readOf('Prompt-1').answer({ name: 'Ask', code: 'hi', params: {} });
  await readOf('Action-1').answer({ name: 'Greet', code: 'return "a"', params: {} });

  expect(h.names()).toEqual(['Greet', 'Ask']);
  expect(h.inFront()).toBe('Ask');
  expect([h.held('Action-1').text?.text, h.held('Prompt-1').text?.text]).toEqual(['return "a"', 'hi']);
});

it('are read again when they are opened again, under the name they had until then', async () => {
  const open = () => h.send({ type: 'codeActions.OPEN_ACTION', actionId: 'Action-1' });
  open();
  await readOf('Action-1').answer({ name: 'Greet', code: 'one', params: {} });

  open();
  expect(h.names()).toEqual(['Greet']);
  await readOf('Action-1').answer({ name: 'Greet everyone', code: 'two', params: {} });

  expect(h.names()).toEqual(['Greet everyone']);
  expect(h.held('Action-1').text?.text).toBe('two');
});

it('have no tab when they are gone by the time their window starts again, and keep one that could not be read', async () => {
  for (const actionId of ['Action-1', 'Action-2', 'Action-3'] as const) {
    h.send({ type: 'codeActions.OPEN_ACTION', actionId });
    await readOf(actionId).answer({ name: actionId, code: '', params: {} });
  }
  h.stop();

  h = await startCode();
  await readOf('Action-1').refuse('Action Action-1 not found', { kind: 'not-found' });
  await readOf('Action-2').refuse('The app is busy', { kind: 'failed' });
  await readOf('Action-3').answer({ name: 'Greet', code: 'one', params: {} });

  expect(h.data().tabs.tabs.map(({ id }) => id)).toEqual(['Action-2', 'Action-3']);
  expect(h.held('Action-2').failure).toBe('The app is busy');
});

it('hold what was typed when a save is refused, saying so, and are read again once it is taken', async () => {
  h.send({ type: 'codeActions.OPEN_ACTION', actionId: 'Action-1' });
  await readOf('Action-1').answer({ name: 'Greet', code: 'one', params: {} });
  h.type('Action-1', 'two');
  const save = () => h.send({ type: 'SAVE_TAB', id: 'Action-1' });

  save();
  await h.latestAsk('saveScript').refuse('Action Action-1 not found', { kind: 'not-found' });
  expect(h.tab('Action-1')).toMatchObject({ isUnsaved: true });
  expect(prompts.notices).toMatchObject([{ kind: 'error', text: 'Action Action-1 not found' }]);

  save();
  await h.latestAsk('saveScript').answer(undefined);
  expect(h.tab('Action-1').isUnsaved).toBeFalsy();
  await readOf('Action-1').answer({ name: 'Greet everyone', code: 'two', params: {} });
  expect(h.names()).toEqual(['Greet everyone']);
});
