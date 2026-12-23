// Taking a turn back from its diff: what is asked for, and what the user is asked first when its files changed since
import { afterEach, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, shallowReactive, shallowRef, type App } from 'vue';
import type { DiffArtifactContent } from '#features/threads/be/types.ts';
import DiffArtifact from '../../../../src/extensions/artifacts/viewers/diff-artifact.vue';

const tell = vi.hoisted(() => vi.fn());
vi.mock('#generated/events.ts', () => ({ tell }));
vi.mock('#generated/state-fe.ts', () => ({
  useState: () => ({ state: shallowRef({ data: { currentThread: { id: 'Thread-1' } } }), child: () => undefined }),
}));
vi.mock('@apackdev/ui/components/UnifiedMonacoEditor', () => ({ default: { render: () => null } }));
vi.mock('@apackdev/ui/components/monaco-config', () => ({ getLanguageFromPath: () => 'plaintext' }));

let app: App | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
  document.body.replaceChildren();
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

/** The viewer over a turn's diff; `show` is the artifact arriving again with the turn as it then is */
function view(turn: Turn) {
  const props = shallowReactive({ artifact: { id: 'Artifact-1', type: 'diff', title: 'Changes', content: { files: [], turn } } });
  const root = document.createElement('div');
  document.body.appendChild(root);
  app = createApp({ render: () => h(DiffArtifact, props as never) });
  app.mount(root);
  const element = (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  return {
    element,
    async press(id: string) {
      element(id)!.click();
      await nextTick();
    },
    async show(next: Turn) {
      props.artifact = { ...props.artifact, content: { files: [], turn: next } };
      await nextTick();
    },
    text: () => root.textContent!,
  };
}

const asked = () => tell.mock.calls.map(([to, event]) => [to, event.eventType, event.payload]);

it('asks for the turn of the diff it shows', async () => {
  const viewer = view(TURN);

  await viewer.press('take-back-turn');

  expect(asked()).toEqual([['threads', 'user.turn.takeBack', { threadId: 'Thread-1', artifactId: 'Artifact-1' }]]);
});

it('names the files changed since, and takes them back too only when told to', async () => {
  const viewer = view(TURN);
  await viewer.press('take-back-turn');

  await viewer.show({ ...TURN, changedSince: ['a.txt'] });

  expect(viewer.element('changed-since-turn')!.textContent).toContain('a.txt');
  expect(viewer.element('changed-since-turn')!.textContent).not.toContain('b.txt');
  expect(viewer.element('take-back-turn')).toBeNull();
  await viewer.press('take-back-anyway');
  expect(asked().at(-1)).toEqual([
    'threads',
    'user.turn.takeBack',
    { threadId: 'Thread-1', artifactId: 'Artifact-1', overwrite: ['a.txt'] },
  ]);
});

it("names the files that may be the user's own from during the turn apart from those changed since, and takes both back", async () => {
  const viewer = view({ ...TURN, changedDuring: ['b.txt'] });
  const question = () => viewer.element('changed-since-turn')!.textContent!;
  expect(question()).toContain('You, or a command the agent ran, changed this file during this turn');
  expect(question()).toContain('b.txt');
  expect(question()).not.toContain('after this turn');

  await viewer.show({ ...TURN, changedSince: ['a.txt'], changedDuring: ['b.txt'] });
  expect(question()).toMatch(/after this turn.*a\.txt.*during this turn.*b\.txt/s);

  await viewer.press('take-back-anyway');
  expect(asked()).toEqual([
    ['threads', 'user.turn.takeBack', { threadId: 'Thread-1', artifactId: 'Artifact-1', overwrite: ['a.txt', 'b.txt'] }],
  ]);
});

it('takes nothing back when the user keeps their changes, and can be asked again', async () => {
  const viewer = view({ ...TURN, changedSince: ['a.txt'] });

  await viewer.press('keep-changes');

  expect(viewer.element('changed-since-turn')).toBeNull();
  expect(asked()).toEqual([]);
  await viewer.press('take-back-turn');
  expect(asked()).toEqual([['threads', 'user.turn.takeBack', { threadId: 'Thread-1', artifactId: 'Artifact-1' }]]);
});

it('says why a turn could not be taken back, and offers nothing for one that was', async () => {
  const viewer = view({ ...TURN, notTakenBack: 'the copy is gone' });
  expect(viewer.text()).toContain('Could not be taken back: the copy is gone');

  await viewer.show({ ...TURN, takenBack: true });

  expect(viewer.text()).toContain('Taken back');
  expect(viewer.element('take-back-turn')).toBeNull();
});
