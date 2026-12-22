// What a Claude Code turn leaves to be looked at and taken back: its diff artifact, however the turn ended. The files are
// written in a real repository, as the agent's tools and its shell would write them.
import { describe, expect, it, vi } from 'vitest';
import { services, type EntityId } from '#generated/services.ts';
import { action as turnCompleted } from '../../../../src/content/actions/claude-code/turn-completed.ts';
import { claudeThread, sendToClaude, standInClaude } from '../_support/stand-in-claude.ts';
import { diffsOf, linesOf, repositoryFolder } from '../_support/repository-folder.ts';

type Claude = ReturnType<typeof standInClaude>;

/** Has the flow see to every turn that is over, once `turns` are */
async function seenTo(claude: Claude, turns = 1) {
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(turns));
  for (const completed of claude.completed()) await turnCompleted(completed, services);
}

const onlyDiffOf = (threadId: EntityId) => {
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
    expect(content.files.map(file => file.changeType)).toEqual(['deleted', 'modified', 'added', 'modified', 'deleted']);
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
    expect(content.turn!.changes).toEqual([{ path: 'a.txt', change: 'modified' }, { path: 'b.txt', change: 'modified' }]);
  });

  it('can be missing altogether, and the turn is still listed to be taken back', async () => {
    const claude = standInClaude();
    const folder = await repositoryFolder();
    const threadId = claudeThread(folder.directory);
    await sendToClaude(threadId, 'do it');

    folder.write('a.txt', "the turn's\n");
    claude.turns[0]!.finish();
    await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
    const [{ turn, ...completed }] = claude.completed() as [Record<string, any>];
    // The store drops its oldest copies when it is over its size
    await turnCompleted({ ...completed, turn: { ...turn, ended: { ...turn.ended, checkpoint: '0'.repeat(40) } } }, services);

    const { content } = onlyDiffOf(threadId);
    expect(content).toMatchObject({ files: [], turn: { changes: [{ path: 'a.txt', change: 'modified' }] } });
  });
});
