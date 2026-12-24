// A diff, and taking the turn it is of back: what is asked for, and what the user is asked first when its files changed since
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, shallowReactive } from 'vue';
import { byRole, fakePrompts, mount, press, settle, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import type { DiffArtifactContent } from '#features/threads/be/types.ts';
import DiffArtifact from '../../../../src/extensions/artifacts/viewers/diff-artifact.vue';

const ask = vi.hoisted(() => vi.fn());
vi.mock('#generated/events.ts', () => ({ ask }));
vi.mock('@apackdev/ui/design/DiffEditor', () => ({ default: ({ modified }: { modified: string }) => modified }));

const prompts = fakePrompts();
beforeEach(() => {
  startFeTestRuntime({ prompts });
  ask.mockResolvedValue({ ok: true });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  ask.mockReset();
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

/** The files each asking named that may be lost; `undefined` where it named none */
const asked = () =>
  ask.mock.calls.map(([to, name, { artifactId, overwrite }]) => {
    expect([to, name, artifactId]).toEqual(['agents', 'takeBack', 'Artifact-1']);
    return overwrite;
  });

it('asks for the turn of the diff it shows', async () => {
  await view(TURN);

  await click('Take back this turn');

  expect(asked()).toEqual([undefined]);
});

it('says why it was not asked for', async () => {
  ask.mockResolvedValue({ ok: false, failure: { kind: 'gone', message: 'It is not kept any more' } });
  await view(TURN);

  await click('Take back this turn');
  await settle();

  expect(prompts.notices).toMatchObject([{ kind: 'error', text: 'It is not kept any more' }]);
});

it('names the files changed since, and takes them back too only when told to', async () => {
  const viewer = await view(TURN);
  await click('Take back this turn');

  await viewer.show({ ...TURN, taken: { outcome: 'asked', since: ['a.txt'], during: [] } });

  expect(question()).toContain('a.txt');
  expect(question()).not.toContain('b.txt');
  expect(offers('Take back this turn')).toBe(false);
  await click('Take back anyway');
  expect(asked().at(-1)).toEqual(['a.txt']);
});

it("names the files that may be the user's own from during the turn apart from those changed since, and takes both back", async () => {
  const viewer = await view({ ...TURN, taken: { outcome: 'asked', since: [], during: ['b.txt'] } });
  expect(question()).toContain('You, or a command the agent ran, changed this file during this turn');
  expect(question()).toContain('b.txt');
  expect(question()).not.toContain('after this turn');

  await viewer.show({ ...TURN, taken: { outcome: 'asked', since: ['a.txt'], during: ['b.txt'] } });
  expect(question()).toMatch(/after this turn.*a\.txt.*during this turn.*b\.txt/s);

  await click('Take back anyway');
  expect(asked()).toEqual([['a.txt', 'b.txt']]);
});

it('takes nothing back when the user keeps their changes, and can be asked again', async () => {
  await view({ ...TURN, taken: { outcome: 'asked', since: ['a.txt'], during: [] } });

  await click('Keep them');

  expect(question()).toBeUndefined();
  expect(asked()).toEqual([]);
  await click('Take back this turn');
  expect(asked()).toEqual([undefined]);
});

it('says why a turn could not be taken back, and offers nothing for one that was', async () => {
  const viewer = await view({ ...TURN, taken: { outcome: 'failed', why: 'the copy is gone' } });
  expect(viewer.text()).toContain('Could not be taken back: the copy is gone');

  await viewer.show({ ...TURN, taken: { outcome: 'done' } });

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
