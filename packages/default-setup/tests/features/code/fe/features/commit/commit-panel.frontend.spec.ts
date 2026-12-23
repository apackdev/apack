// The commit panel as it is drawn over its machine: the buttons it shows for the repository it holds, what each
// one asks for, and what it says when an ask is answered.
import { afterEach, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { state, system, type AnyEvent } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { provide as providePackState } from '#generated/state-fe.ts';
import {
  commitState,
  type CommitEvent,
  type HistoryEvent,
  type RemotesEvent,
  type StashesEvent,
} from '#features/code/fe/features/commit/state.ts';
import CommitPanel from '#features/code/fe/features/commit/CommitPanel.vue';
import { createAskPort, type AskPort } from '../../_support/asks.ts';
import { press } from '../../../../../_support/page.ts';

const CODE_SURFACE = 'default-setup/code';
type File = {
  path: string;
  status: string;
  staged: boolean;
  nameNotText?: true;
  submodule?: { commit: boolean; modified: boolean; untracked: boolean };
};

let app: App | undefined;
let sys: ReturnType<typeof system> | undefined;
let askPort: AskPort | undefined;
let stopRuntime: (() => void) | undefined;

afterEach(() => {
  app?.unmount();
  sys?.stop();
  stopRuntime?.();
  stopFeTestRuntime();
  app = sys = askPort = stopRuntime = undefined;
  document.body.replaceChildren();
});

const settle = async () => {
  await nextTick();
  await nextTick();
};

/** The panel, over a commit machine that has read `status` from the repository, with the code settings `codeSettings` */
async function panel(
  status: { files?: File[]; commitsAhead?: number; hasUpstream?: boolean; operation?: unknown } = {},
  codeSettings: Record<string, unknown> = {},
) {
  askPort = createAskPort();
  sys = system({ side: 'window' });
  sys.attach(askPort.port);

  const fakeCode = state<
    {
      data: { baseDirectory: string; openFiles: unknown[]; settings: Record<string, unknown> };
      starts: { commit: typeof commitState };
    },
    AnyEvent
  >()({
    data: { baseDirectory: '/work/repo', openFiles: [], settings: { showStashes: true, showCommits: true, ...codeSettings } },
    starts: () => ({ commit: commitState }),
    on: {
      OPEN_DIFF_TAB: () => {},
      ACTIVATE_DIFF_TAB: () => {},
      REFRESH_DIFF_TAB: () => {},
      OPEN_FILE_TAB: () => {},
    },
  });
  const codeHandle = sys.start(CODE_SURFACE, fakeCode);
  const commitHandle = sys.child(codeHandle, 'commit');

  const shellSnap = {
    at: 'running.connected',
    data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, commands: [], panelSizes: {} },
  };
  stopRuntime = startFeTestRuntime({
    settings: fakeSettings({ features: { [CODE_SURFACE]: { showStashes: true, showCommits: true } } }),
    stateSystem: {
      read: ({ ref }: { ref: string }) => (ref === 'host/application' ? shellSnap : sys?.read({ ref })),
      subscribe: () => () => {},
      send() {},
    } as never,
  });

  sys.send(commitHandle, { type: 'CODE_STARTED', directory: '/work/repo', openedDirectory: '/work/repo' });
  await askPort.latestAsk('readStatus').answer({
    files: status.files ?? [],
    truncated: false,
    branch: 'main',
    hasUpstream: status.hasUpstream ?? true,
    commitsAhead: status.commitsAhead ?? 0,
    commitsBehind: 0,
    watching: true,
    ...(status.operation ? { operation: status.operation } : {}),
  });

  app = createApp({ render: () => h(CommitPanel) });
  providePackState(app, sys);
  app.mount(document.body.appendChild(document.createElement('div')));
  await settle();
  return {
    send: (event: CommitEvent) => sys!.send(commitHandle, event),
    sendRemotes: (event: RemotesEvent) => sys!.send(sys!.child(commitHandle, 'remotes'), event),
    sendStashes: (event: StashesEvent) => sys!.send(sys!.child(commitHandle, 'stashes'), event),
    sendHistory: (event: HistoryEvent) => sys!.send(sys!.child(commitHandle, 'history'), event),
  };
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const buttonNamed = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
const sent = () => askPort!.made.map((ask) => ask.event.type);
const staged: File = { path: 'a.ts', status: 'modified', staged: true };
const unstaged: File = { path: 'b.ts', status: 'modified', staged: false };

async function typeMessage(text: string) {
  const box = byTestId('commit-message') as HTMLTextAreaElement;
  box.value = text;
  box.dispatchEvent(new Event('input'));
  await settle();
}

it('lists the trailers git read under the message, marks those the settings leave out of a commit, and takes one out when asked', async () => {
  await panel({ files: [staged] }, { trailersRemovedOnCommit: ['co-authored-by'] });
  await typeMessage('feat\n\nCo-authored-by: A\nSigned-off-by: B');
  await askPort!.latestAsk('readTrailers').answer([
    { key: 'Co-authored-by', value: 'A' },
    { key: 'Signed-off-by', value: 'B' },
  ]);
  await settle();

  const chips = [...document.querySelectorAll<HTMLElement>('[data-commit-trailer]')];
  expect(chips.map((chip) => chip.textContent?.includes('removed on commit'))).toEqual([true, false]);

  chips[1]!.querySelector('button')!.click();
  expect(askPort!.asksOf('removeTrailer').map((ask) => ask.event)).toEqual([
    {
      type: 'removeTrailer',
      directory: '/work/repo',
      message: 'feat\n\nCo-authored-by: A\nSigned-off-by: B',
      trailer: { key: 'Signed-off-by', value: 'B' },
    },
  ]);
});

it('offers to update a submodule on another commit, one at a time, saying how far along it is, until it is answered', async () => {
  const moved: File = { path: 'lib', status: 'modified', staged: false, submodule: { commit: true, modified: false, untracked: false } };
  const edited: File = {
    path: 'vendor',
    status: 'modified',
    staged: false,
    submodule: { commit: false, modified: true, untracked: false },
  };
  await panel({ files: [moved, edited, unstaged] });
  const updates = () => [...document.querySelectorAll<HTMLButtonElement>('[data-testid="update-submodule"]')];
  expect(updates()).toHaveLength(1);

  updates()[0]!.click();
  await settle();
  updates()[0]!.click();
  askPort!.latestAsk('updateSubmodule').tell({ during: 'submodule', stage: 'Receiving objects', percent: 40 });
  await vi.waitFor(() => expect(updates()[0]!.title).toBe('Updating submodule Receiving objects 40%'));
  expect(askPort!.asksOf('updateSubmodule').map((ask) => ask.event)).toEqual([
    { type: 'updateSubmodule', directory: '/work/repo', path: 'lib' },
  ]);
  expect(updates()[0]!.disabled).toBe(true);

  await askPort!.latestAsk('updateSubmodule').refuse('lib has local changes', { kind: 'git', code: 'local-changes' });
  await settle();
  expect(updates()[0]!.disabled, 'a failed update lets go of the button').toBe(false);
  expect(document.body.textContent).toContain('lib has local changes');

  updates()[0]!.click();
  await settle();
  await askPort!.latestAsk('updateSubmodule').answer(undefined);
  await settle();
  expect(updates()[0]!.disabled, 'an update answered lets go of the button').toBe(false);
});

it('says a push the user stopped was stopped, not pushed', async () => {
  const commit = await panel({ commitsAhead: 2 });
  buttonNamed('Push (2 commits)')!.click();
  await settle();

  commit.sendRemotes({ type: 'STOP_PUSH' });
  expect(askPort!.latestAsk('push').stopped).toBe(true);
  await settle();

  expect(document.body.textContent).toContain('Push stopped');
  expect(document.body.textContent).not.toContain('Pushed');
});

it('shows Push without a Commit beside it when nothing is staged and there are commits to push', async () => {
  await panel({ commitsAhead: 1 });

  expect(buttonNamed('Push (1 commit)')).toBeDefined();
  expect(byTestId('commit-button'), 'nothing staged: nothing to commit').toBeNull();
});

it('shows an untrusted repository the trust request alone, not the error again beneath it', async () => {
  const commit = await panel();
  commit.send({ type: 'commit.REFRESH_STATUS' });
  await askPort!.latestAsk('readStatus').refuse('This repository has hooks that make git run programs.', {
    kind: 'git',
    code: 'untrusted',
    trust: { repository: '/work/repo/.git', asks: [{ kind: 'hook', name: 'pre-commit', file: '/work/repo/.git/hooks/pre-commit' }] },
  });
  await settle();

  expect(document.body.textContent!.split('This repository has hooks that make git run programs.').length - 1).toBeLessThanOrEqual(1);
  expect(document.querySelector('.border-red-800'), 'the error box').toBeNull();
});

it('takes one commit at a time: Commit is off from the click until its answer', async () => {
  await panel({ files: [staged] });
  await typeMessage('Fix it');
  const button = byTestId('commit-button') as HTMLButtonElement;
  expect(button.disabled).toBe(false);

  button.click();
  await settle();
  expect(button.disabled, 'asked and unanswered').toBe(true);
  button.click();
  expect(sent().filter((type) => type === 'commit')).toHaveLength(1);

  await askPort!.latestAsk('commit').refuse('The hook refused it', { kind: 'git' });
  await settle();
  expect(button.disabled, 'refused: it can be asked again').toBe(false);
});

it('keeps the message box closed to typing while a message is being generated', async () => {
  await panel({ files: [staged] });
  const generate = async () => {
    (document.querySelector('[title="Generate commit message"]') as HTMLElement).click();
    await settle();
  };
  const box = byTestId('commit-message') as HTMLTextAreaElement;
  await generate();
  expect(box.readOnly).toBe(true);
  await askPort!.latestAsk('generateMessage').answer('Generated');
  await settle();
  expect([box.readOnly, box.value]).toEqual([false, 'Generated']);

  await generate();
  await askPort!.latestAsk('generateMessage').refuse('It is not signed in', { kind: 'git' });
  await settle();
  expect([box.readOnly, box.value]).toEqual([false, 'Generated']);
  expect(document.body.textContent).toContain('It is not signed in');
});

it('warns Discard All of a file too large to keep when a row of the list cannot be named', async () => {
  await panel({ files: [unstaged, { path: 'b\\377d', status: 'untracked', staged: false, nameNotText: true }] });
  (document.querySelector('[title="Discard All Changes"]') as HTMLElement).click();
  await settle();
  expect(sent()).toContain('previewDiscard');

  await askPort!.latestAsk('previewDiscard').answer(['b.ts']);
  await settle();

  expect(byTestId('discard-not-kept')?.textContent).toContain('b.ts');
});

it('keeps Commit off during a conflict, as its title says', async () => {
  await panel({ files: [staged, { path: 'c.ts', status: 'unmerged', staged: false }] });
  await typeMessage('Merge');

  const button = byTestId('commit-button') as HTMLButtonElement;
  expect(button.title).toBe('Settle the conflicts first.');
  expect(button.disabled).toBe(true);
});

it('pushes a tag only once the push is confirmed, shows it busy, and says when it is pushed', async () => {
  const commit = await panel();
  commit.sendRemotes({ type: 'GET_ALL_BRANCHES' });
  await askPort!.latestAsk('readBranches').answer({ branches: ['main'], standing: {}, tags: [{ name: 'v1', commit: 'abcdef1234' }] });
  document.querySelector<HTMLInputElement>('input[placeholder="main"]')!.dispatchEvent(new FocusEvent('focus'));
  await settle();
  const pushTag = byTestId('push-tag');
  if (!pushTag) throw new Error(`no tag row drawn: ${document.body.innerHTML.slice(0, 400)}`);

  pushTag.click();
  await settle();
  expect(sent(), 'asked first').not.toContain('pushTag');
  expect(document.body.textContent).toContain('Push the tag v1 to the remote');

  buttonNamed('Confirm')!.click();
  await settle();
  expect(sent()).toContain('pushTag');
  expect(byTestId('tag-busy')).not.toBeNull();

  await askPort!.latestAsk('pushTag').answer(undefined);
  await settle();
  expect(byTestId('tag-busy')).toBeNull();
  expect(document.body.textContent).toContain('v1 is on the remote');
});

it('opens a stash row to its files on a click, and applies it only from its own button', async () => {
  const commit = await panel();
  commit.sendStashes({ type: 'STASH_LIST' });
  await askPort!.latestAsk('readStashes').answer([{ index: 0, ref: 'stash@{0}', message: 'On main: wip', date: '2026-11-14T00:00:00Z' }]);
  await settle();
  const stashes = [...document.querySelectorAll<HTMLElement>('div.cursor-pointer')].find((d) => d.textContent?.includes('STASHES'));
  stashes?.click();
  await settle();

  byTestId('stash-row')!.click();
  await settle();
  expect(sent()).not.toContain('applyStash');

  byTestId('stash-apply')!.click();
  expect(sent()).toContain('applyStash');
});

it('resets to a commit only once that is confirmed, shows it busy, and says a revert can be taken back', async () => {
  const commit = await panel();
  commit.sendHistory({ type: 'LOG_LIST' });
  const entry = (hash: string, parents: string[]) => ({
    hash,
    parents,
    subject: `commit ${hash}`,
    authorName: 'A',
    authorEmail: 'a@example.com',
    date: '2026-11-14T00:00:00Z',
    refs: [],
  });
  await askPort!.latestAsk('readHistory').answer({ commits: [entry('bbbbbbb2', ['aaaaaaa1']), entry('aaaaaaa1', [])] });
  await settle();
  [...document.querySelectorAll<HTMLElement>('div.cursor-pointer')].find((d) => d.textContent?.includes('COMMITS'))!.click();
  await settle();

  (document.querySelector('[title="Revert this commit"]') as HTMLElement).click();
  await settle();
  expect(byTestId('dialog-reversible')?.textContent).toContain('Reverting the new commit');
  expect(byTestId('dialog-irreversible'), 'a revert adds a commit, which can be taken back').toBeNull();
  buttonNamed('Cancel')!.click();
  await settle();

  document.querySelectorAll<HTMLElement>('[data-testid="reset-to-commit"]')[1]!.click();
  await settle();
  expect(sent(), 'asked first').not.toContain('resetToCommit');
  buttonNamed('Confirm')!.click();
  await settle();
  expect(askPort!.latestAsk('resetToCommit').event).toEqual({
    type: 'resetToCommit',
    directory: '/work/repo',
    hash: 'aaaaaaa1',
  });
  expect(byTestId('reset-busy')).not.toBeNull();

  await askPort!.latestAsk('resetToCommit').refuse('refused', { kind: 'git' });
  await settle();
  expect(byTestId('reset-busy'), 'refused: no longer busy').toBeNull();
});

it('commits on Cmd+Enter or Ctrl+Enter in the message box, only where Commit could be pressed', async () => {
  await panel({ files: [staged] });
  const press = async (init: KeyboardEventInit) => {
    byTestId('commit-message')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init }));
    await settle();
  };
  const commits = () => sent().filter((type) => type === 'commit').length;

  await press({ metaKey: true });
  expect(commits(), 'no message: Commit could not be pressed').toBe(0);
  await typeMessage('Fix it');
  await press({});
  await press({ shiftKey: true, metaKey: true });
  expect(commits(), 'Enter alone is a new line').toBe(0);
  await press({ ctrlKey: true, isComposing: true });
  expect(commits(), 'an input method is composing').toBe(0);
  await press({ ctrlKey: true });
  expect(commits()).toBe(1);
  await press({ metaKey: true });
  expect(commits(), 'one commit at a time').toBe(1);
});

it('reaches what can be done with a branch from the branch box: Tab on the branch the arrows are on, and Escape back', async () => {
  const commit = await panel();
  commit.sendRemotes({ type: 'GET_ALL_BRANCHES' });
  await askPort!.latestAsk('readBranches').answer({ branches: ['main', 'feature'], standing: {}, tags: [] });
  const box = document.querySelector<HTMLInputElement>('input[aria-label="Branch"]')!;
  box.focus();
  await press('ArrowDown');
  await press('ArrowDown');
  expect(document.getElementById(box.getAttribute('aria-activedescendant')!)?.textContent).toBe('feature');

  await press('Tab');
  expect(document.activeElement).toBe(byTestId('merge-branch'));
  expect(await press('Escape'), 'used here, so nothing else in the window acts on it').toBe(true);
  expect(document.activeElement).toBe(box);
  expect(box.getAttribute('aria-expanded')).toBe('false');
});

it('closes the stash actions on Escape, and leaves Escape to the rest of the window when they are closed', async () => {
  await panel({ files: [staged] });
  const more = document.querySelector<HTMLElement>('[title="More actions"]')!;
  more.focus();
  await press('Enter');
  expect(more.getAttribute('aria-expanded')).toBe('true');
  expect(await press('Escape')).toBe(true);
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect(await press('Escape')).toBe(false);
});

it('goes on renaming a branch after the Enter that asked to, held down or let go', async () => {
  const commit = await panel();
  commit.sendRemotes({ type: 'GET_ALL_BRANCHES' });
  await askPort!.latestAsk('readBranches').answer({ branches: ['main', 'feature'], standing: {}, tags: [] });
  document.querySelector<HTMLInputElement>('input[aria-label="Branch"]')!.focus();
  await press('ArrowDown');
  byTestId('rename-branch')!.focus();
  await press('Enter');
  await settle();
  const box = byTestId('branch-name-input') as HTMLInputElement;
  expect(document.activeElement).toBe(box);

  await press('Enter', { repeat: true });
  box.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
  await settle();
  expect(byTestId('branch-name-input')).toBe(box);

  box.value = 'trunk';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  await press('Enter');
  expect(askPort!.latestAsk('renameBranch').event).toMatchObject({ to: 'trunk' });
  expect(byTestId('branch-name-input')).toBeNull();
});
