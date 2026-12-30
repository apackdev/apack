// What a turn leaves to be looked at and taken back, however it ended: the changes in the folder it ran in, which here is
// a real repository, written by a fake agent's tools and its shell.
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { takeSystemErrors } from '@apackdev/tools/testing/harness';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import { changeSession } from '#features/agents/be/repository.ts';
import { takeBack } from '#features/agents/be/take-back.ts';
import { cliService } from '#features/code/be/services/cli.ts';
import { rememberTrust } from '#features/sourceControl/be/trust.ts';
import type { Message } from '#features/threads/entities.ts';
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { listArtifacts } from '#features/threads/be/artifacts.ts';
import { chatCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import { agentsAtWork } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, permit, scope } from './_support/chats.ts';
import { diffsOf, folderAt, linesOf, repositoryFolder } from './_support/repository-folder.ts';

const work = agentsAtWork();

/** What each of a thread's turns changed, line by line, the first turn's first */
const changesIn = (thread: IdOf) => diffsOf(thread).map(({ content }) => linesOf(content));

describe.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))('$name', ({ provider, free }) => {
  /** A thread that works in a repository holding `a.txt` and `b.txt`, committed */
  const inRepository = async (settings: Record<string, unknown> = {}) => {
    const folder = await repositoryFolder();
    const one = chatWith(work, provider, settings);
    transact(() => changeSession(one.session().id, { cwd: folder.directory }));
    return { one, folder };
  };

  it('is what the turn changed, and not what the user had not committed', async () => {
    const { one, folder } = await inRepository(free);
    folder.write('b.txt', 'mine\n');
    folder.write('notes.txt', 'mine too\n');
    one.say('write a.txt changed then make made.txt made then say done');
    await one.quiet();

    const [{ id, content }, ...more] = diffsOf(one.thread);
    expect(more).toEqual([]);
    expect(linesOf(content)).toEqual({ 'a.txt': ['-committed', '+changed'], 'made.txt': ['+made'] });
    expect(content.summary).toBe('2 files, +2 -1');
    expect(content.turn).toMatchObject({
      directory: folder.directory,
      changes: [
        { path: 'a.txt', change: 'modified' },
        { path: 'made.txt', change: 'added' },
      ],
      // No tool of the agent's says it wrote this one, so it may be the user's
      maybeYours: ['made.txt'],
    });
    const message = threadQueries.messages(one.thread).at(-1) as Message;
    expect(message.blocks!.find(({ type }) => type === 'tool-activity')!.props.artifactRef).toEqual({
      artifactId: id,
      label: '2 files, +2 -1',
    });
  });

  it('is nothing for a turn that changed nothing', async () => {
    const { one, folder } = await inRepository(free);
    folder.write('b.txt', 'mine\n');
    one.say('read a.txt then say done');
    await one.quiet();
    expect(diffsOf(one.thread)).toEqual([]);
  });

  it('leaves out the text of a file too large to be copied, and lists it all the same', async () => {
    const { one, folder } = await inRepository(free);
    one.say('write b.txt changed then wait go');
    await settles(() => expect(folder.read('b.txt')).toBe('changed\n'));
    folder.write('a.txt', 'x'.repeat(10 * 1024 * 1024 + 1));
    work.agents.release('go');
    await one.quiet();
    const [{ content }] = diffsOf(one.thread);
    expect(linesOf(content)).toEqual({ 'b.txt': ['-committed', '+changed'] });
    expect(content.turn!.changes.map(({ path }) => path)).toEqual(['a.txt', 'b.txt']);
  });

  it('can be taken back where its text can not be read', async () => {
    const { one } = await inRepository(free);
    const reads = vi.spyOn(cliService.git, 'diffBetween').mockRejectedValueOnce(new Error('the copy is gone'));
    onTestFinished(() => reads.mockRestore());
    one.say('write a.txt changed');
    await one.quiet();
    expect(diffsOf(one.thread)[0].content).toMatchObject({ files: [], turn: { changes: [{ path: 'a.txt' }] } });
  });

  it("has the turn fail where it can't be kept, with why below what the agent said", async () => {
    const { one } = await inRepository(free);
    const keeps = vi.spyOn(chatCommands, 'createArtifact').mockImplementationOnce(() => {
      throw new Error('the disk is full');
    });
    onTestFinished(() => keeps.mockRestore());
    one.say('write a.txt changed then say done');
    expect(await one.quiet()).toMatchObject({ state: 'failed', error: 'the disk is full' });
    expect(one.shown().at(-1)).toBe('assistant: [ok] done\n\n⚠️ the disk is full');
    expect(takeSystemErrors()).toMatchObject([{ source: 'agents', message: 'the disk is full' }]);
  });

  it.each([
    ['stopped', async (one: ReturnType<typeof chatWith>) => one.stop()],
    ['not allowed a tool', async (one: ReturnType<typeof chatWith>) => permit(await one.asked(), false)],
  ])('is what it had changed by then where it is %s, which can be taken back', async (_, stop) => {
    const { one, folder } = await inRepository();
    one.say('write a.txt changed then run make it then write b.txt changed');
    await one.asked();
    await stop(one);
    expect(await one.quiet()).toMatchObject({ state: 'stopped' });
    const [{ id, content }] = diffsOf(one.thread);
    expect(linesOf(content)).toEqual({ 'a.txt': ['-committed', '+changed'] });
    await takeBack({ artifactId: id }, scope);
    expect(folder.read('a.txt')).toBe('committed\n');
  });

  it('is what it had changed by then where its process dies', async () => {
    const { one } = await inRepository(free);
    one.say('write a.txt changed then die');
    expect(await one.quiet()).toMatchObject({ state: 'failed' });
    expect(changesIn(one.thread)).toEqual([{ 'a.txt': ['-committed', '+changed'] }]);
  });

  it('is only its own where the next one waited for it', async () => {
    const { one } = await inRepository();
    one.say('write a.txt changed then run make it');
    await one.asked();
    one.say('write b.txt changed');
    await one.quiet();
    expect(changesIn(one.thread)).toEqual([{ 'a.txt': ['-committed', '+changed'] }, { 'b.txt': ['-committed', '+changed'] }]);
  });
});

it("has nothing of what another agent's tools wrote in the same folder meanwhile, but what both of them did", async () => {
  const folder = await repositoryFolder();
  const [one, other] = AGENTS.map(({ provider, free }) => {
    const chat = chatWith(work, provider, free);
    transact(() => changeSession(chat.session().id, { cwd: folder.directory }));
    return chat;
  });
  one.say('write one.txt changed then wait other then write both.txt changed');
  await settles(() => expect(folder.read('one.txt')).toBe('changed\n'));
  other.say('write other.txt changed then write both.txt first then wait one then make made.txt made');
  await settles(() => expect(folder.read('both.txt')).toBe('first\n'));
  work.agents.release('other');
  await one.quiet();
  work.agents.release('one');
  await other.quiet();

  expect(changesIn(one.thread)).toEqual([{ 'both.txt': ['+changed'], 'one.txt': ['+changed'] }]);
  const [{ content }] = diffsOf(other.thread);
  expect(linesOf(content)).toEqual({ 'both.txt': ['+changed'], 'made.txt': ['+made'], 'other.txt': ['+changed'] });
  // What its shell wrote may be the user's. What the other agent wrote is nobody's to ask about here
  expect(content.turn!.maybeYours).toEqual(['made.txt']);
});

it('is called by the names of its files, as far as they fit', async () => {
  const folder = await repositoryFolder();
  const one = chatWith(work, claudeCode, { permissionMode: 'bypassPermissions' });
  transact(() => changeSession(one.session().id, { cwd: folder.directory }));
  for (const [text, files] of Object.entries({
    once: ['a.txt'],
    twice: ['a.txt', 'b.txt'],
    more: Array.from({ length: 12 }, (_, index) => `file-${index + 10}.txt`),
  })) {
    one.say(files.map((file) => `write ${file} ${text}`).join(' then '));
    await one.quiet();
  }
  expect(listArtifacts(one.thread).map(({ title }) => title)).toEqual([
    'Changes to file-10.txt, file-11.txt, file-12.txt, file-13.txt and 8 more',
    'Changes to a.txt, b.txt',
    'Changes to a.txt',
  ]);
});

it('is read in the worktree an agent made for itself, from its first turn on', async () => {
  const main = await repositoryFolder();
  main.write('b.txt', 'mine, in the checkout\n');
  // What a new worktree names is not known before it is there, so one of any other repository is asked about first
  rememberTrust(join(main.directory, '.git'));
  const one = chatWith(work, claudeCode, { permissionMode: 'bypassPermissions', worktree: true });
  transact(() => changeSession(one.session().id, { cwd: main.directory }));
  const worktree = folderAt(join(main.directory, '.claude', 'worktrees', 'its-own'));
  const copies = vi.spyOn(cliService.git, 'checkpoint');
  onTestFinished(() => copies.mockRestore());
  one.say('wait go then write a.txt changed');
  // It is copied once the agent has said that it is there, which is before a model comes to write
  await settles(() => {
    const at = copies.mock.calls.findIndex(([options]) => options?.cwd === worktree.directory);
    expect(copies.mock.settledResults[at]?.type).toBe('fulfilled');
  });
  work.agents.release('go');
  await one.quiet();

  expect(one.session()).toMatchObject({ cwd: worktree.directory, worktreeOf: main.directory });
  const [{ id, content }] = diffsOf(one.thread);
  expect(content.turn).toMatchObject({ directory: worktree.directory, changes: [{ path: 'a.txt', change: 'modified' }] });
  await takeBack({ artifactId: id }, scope);
  expect([worktree.read('a.txt'), main.read('b.txt')]).toEqual(['committed\n', 'mine, in the checkout\n']);

  one.say('make made.txt made then recall');
  await one.quiet();
  expect(one.shown().at(-1)).toBe('assistant: [ok] I was told: wait go then write a.txt changed | make made.txt made then recall');
  expect(changesIn(one.thread)[1]).toEqual({ 'made.txt': ['+made'] });

  // It can't take a session along, so it starts one in the folder it came from, and is told what was said
  one.set({ worktree: false });
  one.say('write a.txt again');
  await one.quiet();
  expect(one.session()).toMatchObject({ cwd: main.directory });
  expect(one.session().worktreeOf).toBeUndefined();
  expect(main.read('a.txt')).toBe('again\n');
});
