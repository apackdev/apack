// The news that a repository changed says which parts of it did, and the commit panel asks again for those
// alone. An edited file changes the status; reading the log, the stashes and the worktrees again for it is three
// git processes in every window that nobody needs. A change in a tab is that tab's to read (`open-files.spec.ts`).
import { afterEach, expect, it } from 'vitest';
import { startCommit, type CommitHarness } from './_support.ts';

const running: CommitHarness[] = [];
afterEach(() => {
  for (const h of running.splice(0)) h.stop();
});

const NOTHING = { status: false, diffs: false, history: false, stashes: false, worktrees: false, refs: false };

const asked = (h: CommitHarness) => h.made.map((ask) => ask.event.type);
const told = (changed: Partial<typeof NOTHING>) => {
  const h = startCommit();
  running.push(h);
  h.send({ type: 'commit.SHOWN' });
  h.reset();
  h.send({ type: 'repository.CHANGED', changed: { ...NOTHING, ...changed } });
  return h;
};

it('asks for the status alone when only the status changed', () => {
  expect(asked(told({ status: true }))).toEqual(['readStatus']);
});

it('asks for each list whose part changed', () => {
  expect(asked(told({ history: true }))).toEqual(['readHistory']);
  expect(asked(told({ stashes: true }))).toEqual(['readStashes']);
  expect(asked(told({ worktrees: true }))).toEqual(['readWorktrees']);
  expect(new Set(asked(told({ status: true, history: true, stashes: true, worktrees: true })))).toEqual(
    new Set(['readStatus', 'readHistory', 'readStashes', 'readWorktrees']),
  );
});

it('asks nothing while the window does not show the code surface, and asks for all that changed when it does', () => {
  const h = startCommit();
  running.push(h);

  h.send({ type: 'repository.CHANGED', changed: { ...NOTHING, status: true, diffs: true, files: ['a.ts'] } });
  h.send({ type: 'repository.CHANGED', changed: { ...NOTHING, history: true, diffs: true, files: ['b.ts'] } });
  expect(h.read().at).toBe('open.hidden');
  expect(asked(h), 'not shown').toEqual([]);

  h.send({ type: 'commit.SHOWN' });
  expect(h.read().at).toBe('open.shown');
  expect(new Set(asked(h))).toEqual(new Set(['readStatus', 'readHistory']));

  h.reset();
  h.send({ type: 'commit.HIDDEN' });
  expect(h.read().at).toBe('open.hidden');
  h.send({ type: 'repository.CHANGED', changed: { ...NOTHING, status: true } });
  expect(asked(h), 'hidden again').toEqual([]);
  h.send({ type: 'commit.SHOWN' });
  h.send({ type: 'commit.SHOWN' });
  expect(h.read().at).toBe('open.shown');
  expect(asked(h), 'what was missed is asked about once').toEqual(['readStatus']);
});

it('resets commitMessage and isGeneratingMessage on repo switch and close', async () => {
  const h = startCommit({ directory: '/repo-a' });
  running.push(h);

  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'feat: repo a draft' });
  h.sendComposer({ type: 'GENERATE_MESSAGE' });
  const asked = h.latestAsk('generateMessage');
  expect(h.read().data.commitMessage).toBe('feat: repo a draft');
  expect(h.read().data.isGeneratingMessage).toBe(true);

  // Switch to repo B: both message and generating flag must reset
  h.send({ type: 'CODE_STARTED', directory: '/repo-b', openedDirectory: '/repo-b' });
  expect(h.read().at).toBe('open.hidden');
  expect(h.read().data.commitMessage).toBe('');
  expect(h.read().data.isGeneratingMessage).toBe(false);
  // What was being written was for the other one
  await asked.answer('feat: repo a');
  expect(h.read().data.commitMessage).toBe('');

  // Staying shown across repo switch enters open.shown directly
  h.send({ type: 'commit.SHOWN' });
  expect(h.read().at).toBe('open.shown');
  h.send({ type: 'CODE_STARTED', directory: '/repo-c', openedDirectory: '/repo-c' });
  expect(h.read().at).toBe('open.shown');

  // Set again, then close (no directory): both must reset
  h.send({ type: 'commit.UPDATE_MESSAGE', message: 'fix: repo b draft' });
  h.sendComposer({ type: 'GENERATE_MESSAGE' });
  h.send({ type: 'CODE_STARTED', directory: '', openedDirectory: '' });
  expect(h.read().at).toBe('closed');
  expect(h.read().data.commitMessage).toBe('');
  expect(h.read().data.isGeneratingMessage).toBe(false);
});
