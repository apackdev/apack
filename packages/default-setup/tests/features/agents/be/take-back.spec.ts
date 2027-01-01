// Taking an agent's turn back, from its diff: the files that turn changed go back to how they were as it started, work
// the user had not committed included, and nothing else is touched. The repository is a real one, written by a fake
// agent's tools, by its shell, and by the user.
import * as fs from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { changeSession } from '#features/agents/be/repository.ts';
import { takeBack } from '#features/agents/be/take-back.ts';
import { noteUserChange } from '#features/code/be/services/user-changes.ts';
import type { TurnTakenBack } from '#features/threads/be/types.ts';
import { getField, transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { rememberFolder } from '#features/code/be/last-folder.ts';
import { settingsOf } from '#generated/settings.ts';
import { agentsAtWork } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, permit, scope, type Chat } from './_support/chats.ts';
import { diffsOf, repositoryFolder } from './_support/repository-folder.ts';

const work = agentsAtWork();
const [{ provider, free, strict }] = AGENTS;

/** A chat whose agent works in a folder of a repository that holds `a.txt` and `b.txt`, committed */
async function inRepository({ inside = '', settings = free } = {}) {
  const folder = await repositoryFolder();
  const one = chatWith(work, provider, settings);
  const cwd = join(folder.directory, inside);
  fs.mkdirSync(cwd, { recursive: true });
  transact(() => changeSession(one.session().id, { cwd }));
  return { one, folder, files: (...names: string[]) => names.map((name) => folder.read(name)) };
}

/** The diff of what a chat's agent did last, once it is done. `meanwhile` is done after `script`, while the turn still goes on */
async function diffOf(one: Chat, script: string, meanwhile?: () => unknown): Promise<IdOf> {
  if (meanwhile) {
    one.say(`${script} then say so far then wait go`);
    await settles(() => expect(one.shown().at(-1)).toMatch(/^assistant:.* so far$/));
    await meanwhile();
    work.agents.release('go');
  } else one.say(script);
  await one.quiet();
  return diffsOf(one.thread).at(-1)!.id;
}

/** Asks for a turn to be taken back, and answers what came of it */
async function takingBack(artifactId: IdOf, overwrite?: string[]): Promise<TurnTakenBack | undefined> {
  await takeBack({ artifactId, overwrite }, scope);
  return (getField(artifactId, 'content') as { turn: { taken?: TurnTakenBack } }).turn.taken;
}

it('puts back what the turn changed and deleted, and removes what it made', async () => {
  const { one, folder, files } = await inRepository();
  // The user's own work, not committed, as the turn starts
  folder.write('b.txt', 'the user was editing this\n');
  folder.write('notes.txt', 'untracked notes\n');
  const diff = await diffOf(one, 'write a.txt changed then write b.txt rewritten then write made.txt made', () =>
    folder.remove('notes.txt'),
  );
  expect(diffsOf(one.thread)[0].content.turn!.changes).toEqual([
    { path: 'a.txt', change: 'modified' },
    { path: 'b.txt', change: 'modified' },
    { path: 'made.txt', change: 'added' },
    { path: 'notes.txt', change: 'deleted' },
  ]);

  expect(await takingBack(diff, ['notes.txt'])).toEqual({ outcome: 'done' });
  expect(files('a.txt', 'b.txt', 'notes.txt', 'made.txt')).toEqual([
    'committed\n',
    'the user was editing this\n',
    'untracked notes\n',
    undefined,
  ]);
});

it('leaves alone every file the turn did not change', async () => {
  const { one, folder, files } = await inRepository();
  const diff = await diffOf(one, 'write a.txt changed');
  folder.write('b.txt', "the user's edit after the turn\n");
  folder.write('new.txt', "the user's new file\n");

  expect(await takingBack(diff)).toEqual({ outcome: 'done' });
  expect(files('a.txt', 'b.txt', 'new.txt')).toEqual(['committed\n', "the user's edit after the turn\n", "the user's new file\n"]);
});

it('asks before losing what was done to a file since the turn ended, and again about one it had not asked about', async () => {
  const { one, folder, files } = await inRepository();
  const diff = await diffOf(one, 'write a.txt changed then write b.txt changed');
  folder.write('b.txt', 'and then by the user\n');

  expect(await takingBack(diff)).toEqual({ outcome: 'asked', since: ['b.txt'], during: [] });
  expect(files('a.txt', 'b.txt'), 'nothing is put back until the user says so').toEqual(['changed\n', 'and then by the user\n']);

  folder.write('a.txt', 'and this one since\n');
  expect(await takingBack(diff, ['b.txt'])).toEqual({ outcome: 'asked', since: ['a.txt', 'b.txt'], during: [] });
  expect(files('a.txt')).toEqual(['and this one since\n']);

  expect(await takingBack(diff, ['a.txt', 'b.txt'])).toEqual({ outcome: 'done' });
  expect(files('a.txt', 'b.txt')).toEqual(['committed\n', 'committed\n']);
});

it("works on the thread's own repository, whichever folder the code panel has open", async () => {
  const { one, files } = await inRepository();
  const other = await repositoryFolder();
  rememberFolder(other.directory);
  settingsOf('code').set({ path: ['defaultBaseDirectory'], value: other.directory });
  const diff = await diffOf(one, 'write a.txt changed');
  other.write('a.txt', 'work in the other repository\n');

  expect(await takingBack(diff)).toEqual({ outcome: 'done' });
  expect([...files('a.txt'), other.read('a.txt')]).toEqual(['committed\n', 'work in the other repository\n']);
});

it('says why a turn could not be taken back', async () => {
  const { one, folder, files } = await inRepository();
  const diff = await diffOf(one, 'write a.txt changed');
  fs.rmSync(join(folder.directory, '.git'), { recursive: true });

  expect(await takingBack(diff)).toEqual({ outcome: 'failed', why: expect.stringContaining('ot a git repository') });
  expect(files('a.txt')).toEqual(['changed\n']);
});

it('takes back a turn that others were taken after', async () => {
  const { one, files } = await inRepository();
  await diffOf(one, 'write a.txt changed');
  await diffOf(one, 'write b.txt changed');

  expect(await takingBack(diffsOf(one.thread)[0].id)).toEqual({ outcome: 'done' });
  expect(files('a.txt', 'b.txt')).toEqual(['committed\n', 'changed\n']);
});

it('is refused for what is not the diff of a turn', async () => {
  await expect(takeBack({ artifactId: 'Artifact-none' }, scope)).rejects.toMatchObject({ kind: 'gone' });
});

describe('a file changed while the turn ran, but not by the agent alone, is asked about', () => {
  it('where no tool of the agent wrote it, and goes back once the user agrees', async () => {
    const { one, folder, files } = await inRepository();
    const diff = await diffOf(one, 'write a.txt changed then make c.txt made', () => folder.write('b.txt', 'typed in another editor\n'));

    expect(await takingBack(diff)).toEqual({ outcome: 'asked', since: [], during: ['b.txt', 'c.txt'] });
    expect(files('a.txt', 'b.txt', 'c.txt')).toEqual(['changed\n', 'typed in another editor\n', 'made\n']);
    expect(await takingBack(diff, ['b.txt', 'c.txt'])).toEqual({ outcome: 'done' });
    expect(files('a.txt', 'b.txt', 'c.txt')).toEqual(['committed\n', 'committed\n', undefined]);
  });

  it('where the user saved it in the app too', async () => {
    const { one, folder } = await inRepository();
    const diff = await diffOf(one, 'write a.txt changed then write b.txt changed', async () => {
      folder.write('b.txt', 'changed\nand typed by the user\n');
      await noteUserChange(join(folder.directory, 'b.txt'));
    });
    expect(await takingBack(diff)).toEqual({ outcome: 'asked', since: [], during: ['b.txt'] });
  });

  it('where a folder the user moved brought it there', async () => {
    const { one, folder } = await inRepository();
    const diff = await diffOf(one, 'write moved/a.txt changed', () => noteUserChange(join(folder.directory, 'moved')));
    expect(await takingBack(diff)).toEqual({ outcome: 'asked', since: [], during: ['moved/a.txt'] });
  });

  it('where the tool that was to write it was not allowed to', async () => {
    const { one, folder } = await inRepository({ settings: strict });
    one.say('write a.txt never');
    const asked = await one.asked();
    folder.write('a.txt', 'so the user wrote it themselves\n');
    permit(asked, false);
    await one.quiet();
    expect(await takingBack(diffsOf(one.thread)[0].id)).toEqual({ outcome: 'asked', since: [], during: ['a.txt'] });
  });

  it('with the ones changed since the turn, each once', async () => {
    const { one, folder } = await inRepository();
    const diff = await diffOf(one, 'write a.txt changed then make b.txt made then make c.txt made');
    folder.write('b.txt', 'and then by the user\n');

    expect(await takingBack(diff)).toEqual({ outcome: 'asked', since: ['b.txt'], during: ['c.txt'] });
    expect(await takingBack(diff, ['b.txt'])).toMatchObject({ outcome: 'asked' });
    expect(await takingBack(diff, ['b.txt', 'c.txt'])).toEqual({ outcome: 'done' });
  });

  it('unless the user saved it before the turn began', async () => {
    const { one, folder, files } = await inRepository();
    folder.write('a.txt', 'typed by the user\n');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 60_000 });
    onTestFinished(() => void vi.useRealTimers());
    await noteUserChange(join(folder.directory, 'a.txt'));
    vi.useRealTimers();

    expect(await takingBack(await diffOf(one, 'write a.txt changed'))).toEqual({ outcome: 'done' });
    expect(files('a.txt')).toEqual(['typed by the user\n']);
  });
});

it("knows the agent's own edits in a folder inside the repository, one above it, and one reached through a link", async () => {
  const { one, folder } = await inRepository({ inside: 'inner' });
  const diff = await diffOf(one, 'write made.txt made then write ../a.txt changed');
  expect(diffsOf(one.thread)[0].content.turn!.changes.map(({ path }) => path)).toEqual(['a.txt', 'inner/made.txt']);
  expect(await takingBack(diff)).toEqual({ outcome: 'done' });

  const link = join(folder.directory, '..', 'link');
  fs.symlinkSync(join(folder.directory, 'inner'), link);
  transact(() => changeSession(one.session().id, { cwd: link }));
  expect(await takingBack(await diffOf(one, 'write made.txt made'))).toEqual({ outcome: 'done' });
  expect(one.shown().join('\n'), 'it goes on with its session there').not.toContain('no longer has its session');
});
