// What needs the person, as the shell has it: the order of the one list, how a person goes through it, and what the system
// is given to tell of it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { state } from '@apackdev/state';
import type { AttentionItem, AttentionReason } from '@apackdev/sdk/define';
import type { Surface, _HostBridge } from '@apackdev/sdk/fe';
import type { ViewUpdate } from '@apackdev/sdk/framework';
import { createShell, NEXT_ATTENTION_COMMAND, type ShellRuntime } from '../../../../src/fe/index.ts';
import { fakeShell } from './fakes.ts';

let app: ShellRuntime;
let shell: ReturnType<typeof fakeShell>;
/** What was shown, each with the surface that was open by then */
let went: [id: string, surface: string][];
/** What hears the list of each feature that is followed, by its ref */
let following: Map<string, (update: ViewUpdate) => void>;
/** A notification was clicked */
let click: (key: string) => void;
const told = vi.fn<_HostBridge['attention']['set']>();

const item = (id: string, reason: AttentionReason = 'question', since = 0, detail?: string): AttentionItem => ({
  id,
  reason,
  title: `The ${id}`,
  detail,
  since,
  open: { type: 'SHOW', id },
});
const shown = () => app.read()!.data;
const keys = () => shown().attention.map(({ key }) => key);
const lists = (ref: string, ...items: AttentionItem[]) => following.get(ref)!({ ok: true, value: items, commit: 0 });

function surface(id: string): Surface {
  const machine = state<{}, { type: 'SHOW'; id: string }>()({
    on: { SHOW: ({ id }) => void went.push([id, shown().activeSurfaceId]) },
  });
  return { id, label: id, icon: 'Zap', state: machine, canvas: {} } as unknown as Surface;
}

function connect({ hasOnboarded = true } = {}) {
  shell.client.connect();
  shell.client.receive({ to: 'host/application', event: { type: 'CLIENT_CONNECTED', hasOnboarded, surfaceVisibility: {} } });
}

beforeEach(() => {
  [went, following] = [[], new Map()];
  told.mockClear();
  shell = fakeShell({ surfaces: [surface('mine/start'), surface('mine/board'), surface('mine/chat')] });
  shell.settings.set({ app: { attention: { notifications: true, dockBadge: true } } });
  shell.client.watchView.mockImplementation(({ ref, view }, hear) => {
    if (view !== 'attention') return () => {};
    following.set(ref, hear);
    return () => following.delete(ref);
  });
  shell.offer(
    { ref: 'mine/start' },
    { ref: 'mine/board', label: 'Board', views: ['attention'] },
    { ref: 'mine/chat', views: ['attention'] },
  );
  const attention = {
    set: told,
    onOpen(callback: typeof click) {
      click = callback;
      return () => {};
    },
  };
  app = createShell({ ...shell.options, attention }).start();
});
afterEach(() => app.stop());

it('lists what waits first, then what failed, then what is done, the longest of each first', () => {
  connect();
  lists('mine/board', item('done', 'done', 1), item('question', 'question', 30), item('error', 'error', 2));
  lists('mine/chat', item('blocked', 'waiting', 20), item('sign-in', 'auth', 50), item('command', 'permission', 40));
  expect(keys()).toEqual([
    'mine/chat/blocked',
    'mine/board/question',
    'mine/chat/command',
    'mine/chat/sign-in',
    'mine/board/error',
    'mine/board/done',
  ]);
});

it('hears of it once a new person has been shown around, and for as long as the pack of a feature runs', () => {
  connect({ hasOnboarded: false });
  expect([...following.keys()]).toEqual([]);
  app.send({ type: 'ONBOARDING_COMPLETE' });
  expect([...following.keys()]).toEqual(['mine/board', 'mine/chat']);
  lists('mine/board', item('a'));
  lists('mine/chat', item('b'));

  shell.offer({ ref: 'mine/chat', views: ['attention'] }, { ref: 'other/terminal', views: ['attention'] });
  expect([...following.keys()]).toEqual(['mine/chat', 'other/terminal']);
  expect(keys()).toEqual(['mine/chat/b']);
});

it('goes on showing it while the backend is away, and hears what its features list after', () => {
  connect();
  lists('mine/board', item('a'));
  shell.client.dropConnection();
  expect(keys()).toEqual(['mine/board/a']);
  connect();
  lists('mine/board', item('b'));
  expect(keys()).toEqual(['mine/board/b']);
});

it('goes to one where its feature shows it, which settles nothing', () => {
  connect();
  lists('mine/board', item('a'), item('b'));
  app.send({ type: 'OPEN_ATTENTION', key: 'mine/board/b' });
  expect([went, keys()]).toEqual([[['b', 'mine/board']], ['mine/board/a', 'mine/board/b']]);
});

it('goes through it with one key, on from where the person was last, and starts over at its end', () => {
  const offered = () => {
    app.send({ type: 'OPEN_PALETTE' });
    app.send({ type: 'CLOSE_PALETTE' });
    return shown().palette.commands.some(({ key }) => key === NEXT_ATTENTION_COMMAND);
  };
  const next = () => {
    app.send({ type: 'RUN_COMMAND', command: NEXT_ATTENTION_COMMAND });
    return went.at(-1)?.[0];
  };
  connect();
  expect([offered(), next()]).toEqual([false, undefined]);
  lists('mine/board', item('a', 'question', 1), item('b', 'question', 2), item('c', 'question', 3));
  expect([offered(), next(), next(), next(), next()]).toEqual([true, 'a', 'b', 'c', 'a']);

  app.send({ type: 'OPEN_ATTENTION', key: 'mine/board/b' });
  expect(next()).toBe('c');
  app.send({ type: 'OPEN_PALETTE' });
  app.send({ type: 'CHOOSE', choice: { kind: 'attention', item: shown().attention[0] } });
  app.send({ type: 'PALETTE_CLOSED' });
  expect(next()).toBe('b');
  app.send({ type: 'OPEN_ATTENTION', key: 'mine/board/c' });
  // Settled, so there is nothing to go on from
  lists('mine/board', item('a', 'question', 1), item('b', 'question', 2));
  expect(next()).toBe('a');
});

it('goes to what a notification was of once that is listed, and nowhere when it was settled by then', () => {
  click('mine/board/a');
  connect();
  lists('mine/chat', item('x'));
  expect(went).toEqual([]);
  lists('mine/board', item('a'));
  expect(went).toEqual([['a', 'mine/board']]);

  click('mine/board/b');
  lists('mine/board', item('a'));
  lists('mine/board', item('a'), item('b'));
  expect(went).toHaveLength(1);
});

it('says which feature can’t list anything, beside what that listed last', () => {
  connect();
  lists('mine/board', item('a'));
  following.get('mine/board')!({ ok: false, error: 'No such table', commit: 0 });
  expect([keys(), shown().attentionProblems]).toEqual([['mine/board/a'], { 'mine/board': "Couldn't check Board: No such table" }]);
  lists('mine/chat', item('b'));
  expect(shown().attentionProblems).toHaveProperty(['mine/board']);
  lists('mine/board', item('a'));
  expect(shown().attentionProblems).toEqual({});

  following.get('mine/board')!({ ok: false, error: 'No such table', commit: 0 });
  shell.offer({ ref: 'mine/chat', views: ['attention'] });
  expect(shown().attentionProblems).toEqual({});
});

it('has the system tell of each, and how many wait, as far as the settings say', () => {
  connect();
  expect(told).toHaveBeenLastCalledWith([], 0);
  const items = [item('command', 'permission', 1, 'npm run build'), item('morning', 'notice', 0, 'Two open'), item('reply', 'done')];
  lists('mine/board', ...items);
  const notices = [
    { key: 'mine/board/command', title: 'The command', body: 'Needs your permission: npm run build' },
    { key: 'mine/board/morning', title: 'The morning', body: 'Two open' },
    { key: 'mine/board/reply', title: 'The reply', body: 'Finished' },
  ];
  expect(told).toHaveBeenLastCalledWith(notices, 1);

  told.mockClear();
  lists('mine/board', ...items);
  app.send({ type: 'SELECT_SURFACE', surface: 'mine/chat' });
  expect(told).not.toHaveBeenCalled();

  const wants = (name: string, value: boolean) => shell.settings.update({ kind: 'app' }, ['attention', name], value);
  void wants('notifications', false);
  expect(told).toHaveBeenLastCalledWith([], 1);
  void wants('dockBadge', false);
  expect(told).toHaveBeenLastCalledWith([], 0);
});
