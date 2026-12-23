// A diff, and taking the turn it is of back: what is asked for, and what the user is asked first when its files changed since
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, shallowReactive, shallowRef } from 'vue';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import type { DiffArtifactContent } from '#features/threads/be/types.ts';
import DiffArtifact from '../../../../src/extensions/artifacts/viewers/diff-artifact.vue';

const tell = vi.hoisted(() => vi.fn());
vi.mock('#generated/events.ts', () => ({ tell }));
vi.mock('#generated/state-fe.ts', () => ({
  useState: () => ({ state: shallowRef({ data: { currentThread: { id: 'Thread-1' } } }), child: () => undefined }),
}));
vi.mock('@apackdev/ui/design/DiffEditor', () => ({ default: ({ modified }: { modified: string }) => modified }));

afterEach(() => {
  unmountAll();
  tell.mockReset();
});

type Turn = NonNullable<DiffArtifactContent['turn']>;
const TURN: Turn = {
  directory: '/work',
  checkpoint: 'before',
  changes: [
    { path: 'a.txt', change: 'modified' },
    { path: 'b.txt', change: 'added' },
  ],
  ended: { checkpoint: 'after', notKept: [] },
};

/** The viewer over a turn's diff; `show` is the artifact arriving again with the turn, or the files, as they then are */
async function view(turn?: Turn, files: DiffArtifactContent['files'] = []) {
  const artifact = (content: Omit<DiffArtifactContent, 'summary'>) => ({
    id: 'Artifact-1',
    type: 'diff',
    title: 'Changes',
    content: { summary: '', ...content },
  });
  const props = shallowReactive<Record<string, unknown>>({ artifact: artifact({ files, turn }) });
  const root = await mount(DiffArtifact, props);
  return {
    async show(next?: Turn, files: DiffArtifactContent['files'] = []) {
      props.artifact = artifact({ files, turn: next });
      await nextTick();
    },
    text: () => root.textContent!,
  };
}

async function click(name: string) {
  byRole('button', name).focus();
  await press('Enter');
}
const offers = (name: string) => [...document.querySelectorAll('button')].some((button) => button.textContent!.trim() === name);
/** What the user is asked about, if they are */
const question = () => document.querySelector('[role="group"]')?.textContent;

const asked = () => tell.mock.calls.map(([to, event]) => [to, event.eventType, event.payload]);

it('asks for the turn of the diff it shows', async () => {
  await view(TURN);

  await click('Take back this turn');

  expect(asked()).toEqual([['threads', 'user.turn.takeBack', { threadId: 'Thread-1', artifactId: 'Artifact-1' }]]);
});

it('names the files changed since, and takes them back too only when told to', async () => {
  const viewer = await view(TURN);
  await click('Take back this turn');

  await viewer.show({ ...TURN, changedSince: ['a.txt'] });

  expect(question()).toContain('a.txt');
  expect(question()).not.toContain('b.txt');
  expect(offers('Take back this turn')).toBe(false);
  await click('Take back anyway');
  expect(asked().at(-1)).toEqual([
    'threads',
    'user.turn.takeBack',
    { threadId: 'Thread-1', artifactId: 'Artifact-1', overwrite: ['a.txt'] },
  ]);
});

it("names the files that may be the user's own from during the turn apart from those changed since, and takes both back", async () => {
  const viewer = await view({ ...TURN, changedDuring: ['b.txt'] });
  expect(question()).toContain('You, or a command the agent ran, changed this file during this turn');
  expect(question()).toContain('b.txt');
  expect(question()).not.toContain('after this turn');

  await viewer.show({ ...TURN, changedSince: ['a.txt'], changedDuring: ['b.txt'] });
  expect(question()).toMatch(/after this turn.*a\.txt.*during this turn.*b\.txt/s);

  await click('Take back anyway');
  expect(asked()).toEqual([
    ['threads', 'user.turn.takeBack', { threadId: 'Thread-1', artifactId: 'Artifact-1', overwrite: ['a.txt', 'b.txt'] }],
  ]);
});

it('takes nothing back when the user keeps their changes, and can be asked again', async () => {
  await view({ ...TURN, changedSince: ['a.txt'] });

  await click('Keep them');

  expect(question()).toBeUndefined();
  expect(asked()).toEqual([]);
  await click('Take back this turn');
  expect(asked()).toEqual([['threads', 'user.turn.takeBack', { threadId: 'Thread-1', artifactId: 'Artifact-1' }]]);
});

it('says why a turn could not be taken back, and offers nothing for one that was', async () => {
  const viewer = await view({ ...TURN, notTakenBack: 'the copy is gone' });
  expect(viewer.text()).toContain('Could not be taken back: the copy is gone');

  await viewer.show({ ...TURN, takenBack: true });

  expect(viewer.text()).toContain('Taken back');
  expect(offers('Take back this turn')).toBe(false);
});

it('shows the changes of the file that is chosen, and stays with it when the diff comes again', async () => {
  const changed = (path: string, text: string) =>
    ({ path, patch: `@@ -1 +1 @@\n-old\n+${text}\n`, added: 1, removed: 1, changeType: 'modified' }) as const;
  const viewer = await view(undefined, [changed('a.txt', 'the first'), changed('b.txt', 'the second')]);
  expect(viewer.text()).toContain('the first');

  byRole('tree', 'Changed files').focus();
  await press('ArrowDown');
  expect(viewer.text()).toContain('the second');
  expect(viewer.text()).not.toContain('the first');

  await viewer.show(undefined, [changed('a.txt', 'the first'), changed('aa.txt', 'another'), changed('b.txt', 'the second, again')]);
  expect(viewer.text()).toContain('the second, again');
});
