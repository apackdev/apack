// What a Claude Code turn leaves to be looked at and taken back: its diff artifact, however the turn ended. The files are
// written in a real repository, as the agent's tools and its shell would write them.
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { services } from '../../../_support/script-services.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { action as denyTool } from '../../../../src/content/actions/claude-code/deny-tool.ts';
import { action as pauseTurn } from '../../../../src/content/actions/claude-code/pause-turn.ts';
import { action as turnCompleted } from '../../../../src/content/actions/claude-code/turn-completed.ts';
import { action as takeBackTurn } from '../../../../src/content/actions/git/take-back-turn.ts';
import {
  claudeState,
  claudeThread,
  messageOf,
  sendToClaude,
  standInClaude,
  writeWithTool,
  type PlayedTurn,
} from '../_support/stand-in-claude.ts';
import { diffsOf, folderAt, linesOf, repositoryFolder } from '../_support/repository-folder.ts';

type Claude = ReturnType<typeof standInClaude>;

/** Has the flow see to every turn that is over, once `turns` are */
async function seenTo(claude: Claude, turns = 1) {
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(turns));
  for (const completed of claude.completed()) await turnCompleted(completed, services);
}

const onlyDiffOf = (threadId: IdOf) => {
  const diffs = diffsOf(threadId);
  expect(diffs).toHaveLength(1);
  return diffs[0]!;
};

describe('the text of a turn', () => {
  it('is what the turn changed: neither what the user had not committed nor what was done after it', async () => {
    const claude = standInClaude();
    const folder = await repositoryFolder();
    folder.write('b.txt', 'committed\nmine\n');
    folder.write('notes.txt', 'mine\n');
    folder.write('old.txt', 'mine too\n');
    const threadId = claudeThread(folder.directory);
    await sendToClaude(threadId, 'do it');

    folder.write('b.txt', "committed\nmine\nthe turn's\n");
    folder.write('notes.txt', "mine\nthe turn's\n");
    folder.remove('old.txt');
    folder.remove('a.txt');
    folder.write('made.txt', 'made\n');
    claude.turns[0]!.finish();
    await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
    // Before the flow has seen to the turn: what the user does next is no part of it
    folder.write('b.txt', 'mine again\n');
    folder.remove('made.txt');
    await seenTo(claude);

    const { content } = onlyDiffOf(threadId);
    expect(linesOf(content)).toEqual({
      'a.txt': ['-committed'],
      'b.txt': ["+the turn's"],
      'made.txt': ['+made'],
      'notes.txt': ["+the turn's"],
      'old.txt': ['-mine too'],
    });
    expect(content.files.map((file) => file.changeType)).toEqual(['deleted', 'modified', 'added', 'modified', 'deleted']);
    expect(content.summary).toBe('5 files, +3 -2');
  });

  it('is left out for a file too large to be copied, which is listed all the same', async () => {
    const claude = standInClaude();
    const folder = await repositoryFolder();
    const threadId = claudeThread(folder.directory);
    await sendToClaude(threadId, 'do it');

    folder.write('a.txt', 'x'.repeat(10 * 1024 * 1024 + 1));
    folder.write('b.txt', "the turn's\n");
    claude.turns[0]!.finish();
    await seenTo(claude);

    const { content } = onlyDiffOf(threadId);
    expect(linesOf(content)).toEqual({ 'b.txt': ['-committed', "+the turn's"] });
    expect(content.turn!.changes).toEqual([
      { path: 'a.txt', change: 'modified' },
      { path: 'b.txt', change: 'modified' },
    ]);
  });

  it('can be missing altogether, and the turn is still listed to be taken back', async () => {
    const claude = standInClaude();
    const folder = await repositoryFolder();
    const threadId = claudeThread(folder.directory);
    await sendToClaude(threadId, 'do it');

    folder.write('a.txt', "the turn's\n");
    claude.turns[0]!.finish();
    await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
    const { turn, ...completed } = claude.completed()[0]!;
    // The store drops its oldest copies when it is over its size
    await turnCompleted({ ...completed, turn: { ...turn, ended: { ...turn.ended, checkpoint: '0'.repeat(40) } } }, services);

    const { content } = onlyDiffOf(threadId);
    expect(content).toMatchObject({ files: [], turn: { changes: [{ path: 'a.txt', change: 'modified' }] } });
  });
});

/** The CLI asks to use a tool, and waits for the answer */
const asks = (tool: string, requestId = 'r1') => ({
  type: 'control_request',
  request_id: requestId,
  request: { subtype: 'can_use_tool', tool_name: tool, input: {} },
});

/** A turn waiting for the user to allow it a tool, having changed `a.txt` */
async function parkedTurn(claude: Claude, state: Record<string, unknown> = {}) {
  const folder = await repositoryFolder();
  const threadId = claudeThread(folder.directory, state);
  await sendToClaude(threadId, 'do it');
  writeWithTool(claude.turns[0]!, path.join(folder.directory, 'a.txt'), "the turn's\n");
  claude.turns[0]!.say(asks('Bash'));
  await vi.waitFor(() => expect(claudeState(threadId).pendingControlRequest).toBeDefined());
  return { folder, threadId };
}

describe('a turn the user stops', () => {
  it.each([
    ['by pausing it', pauseTurn],
    ['by denying it a tool', denyTool],
  ])('%s leaves what it had changed by then, to be taken back', async (_, stop) => {
    const claude = standInClaude();
    const { folder, threadId } = await parkedTurn(claude);

    await stop({ threadId }, services);
    await seenTo(claude);

    expect(claude.turns[0]!.killed).toBe(true);
    expect(claude.completed()[0]).toMatchObject({ stopped: true, hadErrors: false });
    expect(claudeState(threadId)).toMatchObject({ chatState: 'idle' });
    expect(claudeState(threadId)).not.toHaveProperty('pendingControlRequest');
    const { id, content } = onlyDiffOf(threadId);
    expect(linesOf(content)).toEqual({ 'a.txt': ['-committed', "+the turn's"] });
    expect(await takeBackTurn({ artifactId: id }, services)).toEqual({ success: true });
    expect(folder.read('a.txt')).toBe('committed\n');
  });

  it('by sending it something else leaves what it had changed, and the turn that follows only its own', async () => {
    const claude = standInClaude();
    const { folder, threadId } = await parkedTurn(claude);

    const next = await sendToClaude(threadId, 'no, do this');

    await vi.waitFor(() => expect(claude.turns).toHaveLength(2));
    expect(claude.turns[1]!.options.prompt).toMatch(/no, do this$/);
    expect(messageOf(threadId, next.messageId).status, 'it no longer waits').toBeFalsy();
    folder.write('b.txt', "the next turn's\n");
    claude.turns[1]!.finish();
    await seenTo(claude, 2);
    expect(diffsOf(threadId).map((diff) => linesOf(diff.content))).toEqual([
      { 'a.txt': ['-committed', "+the turn's"] },
      { 'b.txt': ['-committed', "+the next turn's"] },
    ]);
  });

  it('keeps the thread until what it changed has been read, and a message sent meanwhile waits', async () => {
    const claude = standInClaude();
    const { threadId } = await parkedTurn(claude);
    await pauseTurn({ threadId }, services);

    expect((await sendToClaude(threadId, 'and now this')).result).toEqual({ success: true, queued: true });

    await vi.waitFor(() => expect(claude.turns).toHaveLength(2));
    expect(claude.completed()[0]).toMatchObject({ stopped: true, turn: { changes: [{ path: 'a.txt' }] } });
    claude.turns[1]!.finish();
    await vi.waitFor(() => expect(claude.completed()).toHaveLength(2));
    expect(claude.completed()[1]!.stopped, 'and was not stopped itself').toBeFalsy();
  });

  it('is not gone on with, whatever the thread is working toward', async () => {
    const claude = standInClaude();
    const goal = { condition: 'it works', setAt: 1, status: 'active', iterations: 0 };
    const { threadId } = await parkedTurn(claude, { goal });

    await pauseTurn({ threadId }, services);
    await seenTo(claude);

    expect(claude.turns).toHaveLength(1);
    expect(claudeState(threadId)).toMatchObject({ goal, chatState: 'idle' });
  });

  it('asks nothing more, though it had asked by the time it was stopped', async () => {
    const claude = standInClaude();
    const folder = await repositoryFolder();
    const threadId = claudeThread(folder.directory);
    await sendToClaude(threadId, 'do it');
    // Printed, and not read yet
    claude.turns[0]!.say(asks('Bash'));

    await pauseTurn({ threadId }, services);
    await seenTo(claude);

    expect(claudeState(threadId)).toMatchObject({ chatState: 'idle' });
    expect(claudeState(threadId)).not.toHaveProperty('pendingControlRequest');
  });
});

describe('a turn a goal goes on from', () => {
  it('leaves what it changed all the same', async () => {
    const claude = standInClaude();
    const folder = await repositoryFolder();
    const threadId = claudeThread(folder.directory, { goal: { condition: 'it works', setAt: 1, status: 'active', iterations: 0 } });
    await sendToClaude(threadId, 'do it');
    folder.write('a.txt', "the turn's\n");

    claude.turns[0]!.finish();
    await seenTo(claude);

    expect(claude.turns, 'and the next one is under way').toHaveLength(2);
    expect(linesOf(onlyDiffOf(threadId).content)).toEqual({ 'a.txt': ['-committed', "+the turn's"] });
    claude.turns[1]!.finish('GOAL_MET');
    await vi.waitFor(() => expect(claude.completed()).toHaveLength(2));
  });
});

describe('a turn whose process dies', () => {
  it('leaves what it had changed by then, to be taken back', async () => {
    const claude = standInClaude();
    const folder = await repositoryFolder();
    const threadId = claudeThread(folder.directory);
    await sendToClaude(threadId, 'do it');
    writeWithTool(claude.turns[0]!, path.join(folder.directory, 'a.txt'), "the turn's\n");

    claude.turns[0]!.die(new Error('claude exited with code 137'));
    await seenTo(claude);

    const { id, content } = onlyDiffOf(threadId);
    expect(linesOf(content)).toEqual({ 'a.txt': ['-committed', "+the turn's"] });
    expect(await takeBackTurn({ artifactId: id }, services)).toEqual({ success: true });
    expect(folder.read('a.txt')).toBe('committed\n');
  });
});

describe('a turn in a worktree of its own', () => {
  const init = (cwd: string) => ({ type: 'system', subtype: 'init', session_id: 'session-1', model: 'a-model', cwd });

  /** What the CLI does with a turn: says where it runs, then asks before it writes */
  async function writesIn(turn: PlayedTurn, cwd: string, write: () => void) {
    turn.say(init(cwd));
    turn.say(asks('Write'));
    await vi.waitFor(() => expect(turn.responses).toHaveLength(1));
    write();
    turn.finish();
  }

  it('leaves what it changed there, from the first turn on', async () => {
    const claude = standInClaude();
    const main = await repositoryFolder();
    main.write('b.txt', 'mine, in the checkout\n');
    const worktree = folderAt(`${main.directory}-worktree`);
    const threadId = claudeThread(main.directory, { useWorktree: true });

    await sendToClaude(threadId, 'do it');
    expect(claude.turns[0]!.options).toMatchObject({ cwd: main.directory, worktree: true });
    // The CLI makes the worktree as it starts
    await main.git('worktree', 'add', '--quiet', '-b', 'its-own', worktree.directory);
    await writesIn(claude.turns[0]!, worktree.directory, () =>
      writeWithTool(claude.turns[0]!, path.join(worktree.directory, 'a.txt'), "the turn's\n"),
    );
    await seenTo(claude);

    const { id, content } = onlyDiffOf(threadId);
    expect(content.turn).toMatchObject({ directory: worktree.directory, changes: [{ path: 'a.txt', change: 'modified' }] });
    expect(linesOf(content)).toEqual({ 'a.txt': ['-committed', "+the turn's"] });
    expect(claude.contextReads, 'the session is looked for where it is').toMatchObject([{ cwd: worktree.directory }]);
    expect(await takeBackTurn({ artifactId: id }, services)).toEqual({ success: true });
    expect([worktree.read('a.txt'), main.read('b.txt')]).toEqual(['committed\n', 'mine, in the checkout\n']);

    await sendToClaude(threadId, 'and this');
    await writesIn(claude.turns[1]!, worktree.directory, () => worktree.write('made.txt', 'made\n'));
    await vi.waitFor(() => expect(claude.completed()).toHaveLength(2));
    expect(claude.completed()[1]!.turn).toMatchObject({ directory: worktree.directory, changes: [{ path: 'made.txt', change: 'added' }] });
  });
});
