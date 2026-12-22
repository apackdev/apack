// What a Codex turn leaves to be looked at and taken back: its diff artifact, however the turn ended. The files are
// written in a real repository, as the agent's tools and its shell would write them.
import { expect, it, vi } from 'vitest';
import { services } from '#generated/services.ts';
import { action as turnCompleted } from '../../../../src/content/actions/codex/turn-completed.ts';
import { codexThread, sendToCodex, standInCodex } from '../_support/stand-in-codex.ts';
import { diffsOf, linesOf, repositoryFolder } from '../_support/repository-folder.ts';

type Codex = ReturnType<typeof standInCodex>;

/** Has the flow see to every turn that is over, once `turns` are */
async function seenTo(codex: Codex, turns = 1) {
  await vi.waitFor(() => expect(codex.completed()).toHaveLength(turns));
  return Promise.all(codex.completed().map(completed => turnCompleted(completed, services)));
}

it('shows what the turn changed, and not what the user had not committed', async () => {
  const codex = standInCodex();
  const folder = await repositoryFolder();
  folder.write('b.txt', 'committed\nmine\n');
  const threadId = codexThread({ cwd: folder.directory });
  await sendToCodex(threadId, 'do it');
  codex.begin('turn-1');

  folder.write('b.txt', "committed\nmine\nthe turn's\n");
  folder.write('made.txt', 'made\n');
  codex.complete('turn-1');
  await seenTo(codex);

  const [diff] = diffsOf(threadId);
  expect(linesOf(diff!.content)).toEqual({ 'b.txt': ["+the turn's"], 'made.txt': ['+made'] });
});
