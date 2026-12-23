// Taking back an agent's turn, from its diff artifact: the files that turn changed go back to how they were as it
// started, work the user had not committed included, and nothing else is touched. The turn here is files written as an
// agent's tools and its shell would write them, in a real repository; everything else is the app's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { featureSettings } from '#generated/settings.ts';
import { services, type EntityId } from '#generated/services.ts';
import { repository } from '#generated/repository.ts';
import { noteUserChange } from '#features/code/be/services/user-changes.ts';
import type { DiffArtifactContent } from '#features/threads/be/types.ts';
import { action as takeBackTurn } from '../../../../src/content/actions/git/take-back-turn.ts';
import { action as turnCompleted } from '../../../../src/content/actions/claude-code/turn-completed.ts';
import { claudeThread, sendToClaude, standInClaude, type PlayedTurn } from '../_support/stand-in-claude.ts';

const dirs: string[] = [];
let directory: string;
const file = (name: string) => path.join(directory, name);
const read = (name: string) => fs.existsSync(file(name)) ? fs.readFileSync(file(name), 'utf8') : undefined;
const git = (cwd: string, ...args: string[]) =>
  execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd });

/** A repository holding `a.txt` and `b.txt`, committed */
async function repositoryFolder(): Promise<string> {
  const made = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-turn-')));
  dirs.push(made);
  await git(made, 'init', '--quiet', '--initial-branch=main');
  for (const name of ['a.txt', 'b.txt']) fs.writeFileSync(path.join(made, name), 'committed\n');
  await git(made, 'add', '.');
  await git(made, 'commit', '--quiet', '-m', 'first');
  return made;
}

beforeEach(async () => {
  directory = await repositoryFolder();
  featureSettings.forFeature('code').set({ path: ['baseDirectory'], value: directory });
});
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

/** The agent of a turn writing a file with its own tool, as the CLI prints that; `refused` leaves the file alone */
function writeWithTool(turn: PlayedTurn, at: string, text: string, { refused = false } = {}) {
  const id = `tool-${at}`;
  turn.say({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Write', input: { file_path: at, content: text } }] } });
  if (!refused) fs.writeFileSync(at, text);
  turn.say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: refused ? 'no' : 'ok', is_error: refused }] } });
}
type AgentWrites = (name: string, text: string, how?: { refused?: boolean }) => void;

/**
 * Runs a turn in the thread's folder that does `work`, and gives its diff artifact. What `work` writes with the tool it
 * is given is the agent's own; what it does to the files by itself is a command's, or the user's
 */
async function turnDoing(work: (writes: AgentWrites) => unknown, folder = directory) {
  const claude = standInClaude();
  const threadId = claudeThread(folder);
  await sendToClaude(threadId, 'do it');
  await work((name, text, how) => writeWithTool(claude.turns[0]!, path.join(folder, name), text, how));
  claude.turns[0]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
  await turnCompleted(claude.completed()[0]!, services);
  return diffsOf(threadId).at(-1)!;
}

/** The thread's diff artifacts, oldest first */
const diffsOf = (threadId: EntityId) =>
  (repository.chatQueries.threadData(threadId)!.artifacts as any[]).filter(each => each.type === 'diff').reverse();
const turnOf = (artifact: { id: string }) => (services.artifact.contentOf(artifact.id as EntityId) as DiffArtifactContent).turn!;
const takeBack = (artifact: { id: string }, overwrite?: string[]) => takeBackTurn({ artifactId: artifact.id, ...(overwrite && { overwrite }) }, services);

it('lists what a turn changed, and taking it back leaves the files as they were before it', async () => {
  // The user's own work, not committed, as the turn starts
  fs.writeFileSync(file('b.txt'), 'the user was editing this\n');
  fs.writeFileSync(file('notes.txt'), 'untracked notes\n');
  const before = ['a.txt', 'b.txt', 'notes.txt'].map(read);

  // An edit, an edit over the user's, a file deleted from a shell, and a file made
  const artifact = await turnDoing((writes) => {
    writes('a.txt', 'changed by the agent\n');
    writes('b.txt', 'the agent rewrote it\n');
    fs.rmSync(file('notes.txt'));
    writes('made.txt', 'made by the agent\n');
  });

  expect(turnOf(artifact).changes).toEqual([
    { path: 'a.txt', change: 'modified' },
    { path: 'b.txt', change: 'modified' },
    { path: 'made.txt', change: 'added' },
    { path: 'notes.txt', change: 'deleted' },
  ]);
  expect(await takeBack(artifact, ['notes.txt'])).toEqual({ success: true });
  expect(['a.txt', 'b.txt', 'notes.txt'].map(read)).toEqual(before);
  expect(read('made.txt'), 'what the turn made is gone').toBeUndefined();
  expect(turnOf(artifact).takenBack).toBe(true);
});

it('leaves alone every file the turn did not change', async () => {
  const artifact = await turnDoing((writes) => writes('a.txt', 'changed by the agent\n'));
  fs.writeFileSync(file('b.txt'), "the user's edit after the turn\n");
  fs.writeFileSync(file('new.txt'), "the user's new file\n");

  expect(await takeBack(artifact)).toEqual({ success: true });

  expect(read('a.txt')).toBe('committed\n');
  expect(read('b.txt')).toBe("the user's edit after the turn\n");
  expect(read('new.txt')).toBe("the user's new file\n");
});

it('asks before losing what was done to a file since the turn ended, naming it', async () => {
  const artifact = await turnDoing((writes) => {
    writes('a.txt', 'changed by the agent\n');
    writes('b.txt', 'changed by the agent too\n');
  });
  fs.writeFileSync(file('b.txt'), 'and then by the user\n');

  expect(await takeBack(artifact)).toEqual({ success: false, changedSince: ['b.txt'] });
  expect([read('a.txt'), read('b.txt')], 'nothing is put back until the user says so').toEqual(['changed by the agent\n', 'and then by the user\n']);
  expect(turnOf(artifact)).toMatchObject({ changedSince: ['b.txt'] });

  expect(await takeBack(artifact, ['b.txt'])).toEqual({ success: true });
  expect([read('a.txt'), read('b.txt')]).toEqual(['committed\n', 'committed\n']);
  expect(turnOf(artifact)).toMatchObject({ takenBack: true });
  expect(turnOf(artifact).changedSince).toBeUndefined();
});

it('asks again about a file the user was not asked about', async () => {
  const artifact = await turnDoing((writes) => {
    writes('a.txt', 'changed by the agent\n');
    writes('b.txt', 'changed by the agent too\n');
  });
  fs.writeFileSync(file('a.txt'), 'and then by the user\n');
  await takeBack(artifact);
  fs.writeFileSync(file('b.txt'), 'and this one since\n');

  expect(await takeBack(artifact, ['a.txt'])).toEqual({ success: false, changedSince: ['a.txt', 'b.txt'] });
  expect(read('b.txt')).toBe('and this one since\n');
});

it("works on the thread's own repository, whichever folder the code panel has open", async () => {
  const other = await repositoryFolder();
  featureSettings.forFeature('code').set({ path: ['baseDirectory'], value: other });
  featureSettings.forFeature('code').set({ path: ['defaultBaseDirectory'], value: other });

  const artifact = await turnDoing((writes) => writes('a.txt', 'changed by the agent\n'));
  fs.writeFileSync(path.join(other, 'a.txt'), 'work in the other repository\n');

  expect(turnOf(artifact).changes).toEqual([{ path: 'a.txt', change: 'modified' }]);
  expect(await takeBack(artifact)).toEqual({ success: true });
  expect(read('a.txt')).toBe('committed\n');
  expect(fs.readFileSync(path.join(other, 'a.txt'), 'utf8')).toBe('work in the other repository\n');
});

it('says why a turn could not be taken back', async () => {
  const artifact = await turnDoing((writes) => writes('a.txt', 'changed by the agent\n'));
  fs.rmSync(file('.git'), { recursive: true });

  const result = await takeBack(artifact);

  expect(result).toMatchObject({ success: false, reason: expect.any(String) });
  expect(turnOf(artifact)).toMatchObject({ notTakenBack: (result as { reason: string }).reason });
  expect(read('a.txt')).toBe('changed by the agent\n');
});

it('keeps the diff of a turn a message was waiting on, and what it can be taken back to', async () => {
  const claude = standInClaude();
  const threadId = claudeThread(directory);
  await sendToClaude(threadId, 'first');
  await sendToClaude(threadId, 'second');
  writeWithTool(claude.turns[0]!, file('a.txt'), 'changed by the first turn\n');
  claude.turns[0]!.finish();
  await vi.waitFor(() => expect(claude.turns).toHaveLength(2));
  writeWithTool(claude.turns[1]!, file('b.txt'), 'changed by the second turn\n');
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
  await turnCompleted(claude.completed()[0]!, services);
  claude.turns[1]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(2));
  await turnCompleted(claude.completed()[1]!, services);

  const [first, second] = diffsOf(threadId);
  expect([turnOf(first), turnOf(second)].map(turn => turn.changes.map(change => change.path))).toEqual([['a.txt'], ['b.txt']]);
  expect((services.artifact.contentOf(first.id) as DiffArtifactContent).files.map(each => each.path)).toEqual(['a.txt']);
  expect(await takeBack(first)).toEqual({ success: true });
  expect([read('a.txt'), read('b.txt')]).toEqual(['committed\n', 'changed by the second turn\n']);
});

describe('a file changed while the turn ran, but not by the agent alone', () => {
  /** What asking to take a turn back asks about first, having put nothing back */
  async function askedAbout(artifact: { id: string }) {
    const before = ['a.txt', 'b.txt'].map(read);
    const { success, changedDuring } = await takeBack(artifact) as { success: boolean; changedDuring?: string[] };
    if (!success) expect(['a.txt', 'b.txt'].map(read), 'nothing is put back until the user says so').toEqual(before);
    expect(turnOf(artifact).changedDuring).toEqual(changedDuring);
    return changedDuring;
  }

  it('is asked about by name when no tool of the agent wrote it, and goes back once the user agrees', async () => {
    const artifact = await turnDoing((writes) => {
      writes('a.txt', 'changed by the agent\n');
      fs.writeFileSync(file('b.txt'), 'the user typed this in another editor\n');
    });

    expect(await askedAbout(artifact)).toEqual(['b.txt']);

    expect(await takeBack(artifact, ['b.txt'])).toEqual({ success: true });
    expect(['a.txt', 'b.txt'].map(read)).toEqual(['committed\n', 'committed\n']);
    expect(turnOf(artifact).changedDuring).toBeUndefined();
  });

  it('is asked about when the user saved it in the app too, before or after the agent wrote it', async () => {
    const save = async (name: string, text: string) => {
      fs.writeFileSync(file(name), text);
      await noteUserChange(file(name));
    };

    const artifact = await turnDoing(async (writes) => {
      await save('a.txt', 'typed by the user\n');
      writes('a.txt', "typed by the user\nand the agent's\n");
      writes('b.txt', "the agent's\n");
      await save('b.txt', "the agent's\nand typed by the user\n");
    });

    expect(await askedAbout(artifact)).toEqual(['a.txt', 'b.txt']);
  });

  it('is asked about when a folder the user moved brought it there', async () => {
    const artifact = await turnDoing(async (writes) => {
      fs.mkdirSync(file('moved'));
      writes('moved/a.txt', 'changed by the agent\n');
      await noteUserChange(file('moved'));
    });

    expect(await askedAbout(artifact)).toEqual(['moved/a.txt']);
  });

  it('is asked about when the tool that was to write it was refused', async () => {
    const artifact = await turnDoing((writes) => {
      writes('a.txt', 'never written\n', { refused: true });
      fs.writeFileSync(file('a.txt'), 'so the user wrote it themselves\n');
    });

    expect(await askedAbout(artifact)).toEqual(['a.txt']);
  });

  it('is asked about with the ones changed since the turn, each once', async () => {
    const artifact = await turnDoing((writes) => {
      writes('a.txt', 'changed by the agent\n');
      fs.writeFileSync(file('b.txt'), 'by a command\n');
      fs.writeFileSync(file('c.txt'), 'by a command\n');
    });
    fs.writeFileSync(file('b.txt'), 'and then by the user\n');

    expect(await takeBack(artifact)).toEqual({ success: false, changedSince: ['b.txt'], changedDuring: ['c.txt'] });
    expect(await takeBack(artifact, ['b.txt'])).toMatchObject({ success: false });
    expect(await takeBack(artifact, ['b.txt', 'c.txt'])).toEqual({ success: true });
  });

  it('is not one the user saved before the turn began', async () => {
    fs.writeFileSync(file('a.txt'), 'typed by the user\n');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 60_000 });
    await noteUserChange(file('a.txt'));
    vi.useRealTimers();

    const artifact = await turnDoing((writes) => writes('a.txt', 'changed by the agent\n'));

    expect(await takeBack(artifact)).toEqual({ success: true });
    expect(read('a.txt')).toBe('typed by the user\n');
  });
});

it("knows the agent's own edits in a folder inside the repository, one above it, and one reached through a link", async () => {
  fs.mkdirSync(file('inner'));
  const link = `${directory}-link`;
  fs.symlinkSync(file('inner'), link);
  dirs.push(link);

  const artifact = await turnDoing((writes) => {
    writes('made.txt', 'made by the agent\n');
    writes('../a.txt', 'changed by the agent\n');
  }, file('inner'));
  expect(turnOf(artifact).changes.map(({ path }) => path)).toEqual(['a.txt', 'inner/made.txt']);
  expect(await takeBack(artifact)).toEqual({ success: true });

  const throughLink = await turnDoing((writes) => writes('made.txt', 'made by the agent\n'), link);
  expect(await takeBack(throughLink)).toEqual({ success: true });
});
