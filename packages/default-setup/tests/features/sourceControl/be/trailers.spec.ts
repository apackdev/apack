// The trailers at the end of the message the commit panel commits: what the window is told they are, one taken out when
// asked, and the ones the settings name (`trailersRemovedOnCommit`) left out of what is committed or amended, and of what the
// flows are told. Driven through source control's commands as a window drives them, over a real repository.
import { afterEach, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';
import { settingsOf } from '#generated/settings.ts';
import { answered } from '../../../_support/asks.ts';
import { hearFlowEvents } from '../../../_support/flow-events.ts';

const asWindow = { client: 'c-main' };
const dirs: string[] = [];
let app: Awaited<ReturnType<typeof startApp>> | undefined;
afterEach(async () => {
  await app?.stop();
  app = undefined;
  resetTestData();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const git = async (cwd: string, ...args: string[]) =>
  (await execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd })).stdout.trim();

/** Source control over a repository with one commit and a change to it staged */
async function staged() {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-trailers-')));
  dirs.push(directory);
  await git(directory, 'init', '--quiet', '--initial-branch=main');
  fs.writeFileSync(path.join(directory, 'a.txt'), 'one\n');
  await git(directory, 'add', '.');
  await git(directory, 'commit', '--quiet', '-m', 'first');
  fs.writeFileSync(path.join(directory, 'a.txt'), 'two\n');
  await git(directory, 'add', '.');
  app = await startApp({ systems: ['sourceControl'] });
  await app.connect();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  await app.settle();
  return { app, directory, lastMessage: () => git(directory, 'log', '-1', '--format=%B') };
}

const MESSAGE = 'feat: a thing\n\nWhy it is done.\n\nCo-authored-by: Agent <agent@example.com>\nSigned-off-by: Test <test@example.com>';

it('commits without the trailers the settings name, Co-authored-by unless they say otherwise', async () => {
  const { app, directory, lastMessage } = await staged();
  const heard = hearFlowEvents();

  const committed = app.ask('sourceControl', 'commit', { directory, message: MESSAGE }, asWindow);

  const kept = 'feat: a thing\n\nWhy it is done.\n\nSigned-off-by: Test <test@example.com>';
  await answered(committed);
  expect(await lastMessage()).toBe(kept);
  const hash = await git(directory, 'rev-parse', 'HEAD');
  expect(heard).toEqual([['git.committed', { directory, branch: 'main', hash, message: kept }]]);
});

it('commits every trailer when the settings name none', async () => {
  const { app, directory, lastMessage } = await staged();
  settingsOf('sourceControl').set({ path: ['trailersRemovedOnCommit'], value: [] });

  const committed = app.ask('sourceControl', 'commit', { directory, message: MESSAGE }, asWindow);

  await answered(committed);
  expect(await lastMessage()).toBe(MESSAGE);
});

it('amends with a message without the trailers the settings name, whatever the case of their keys', async () => {
  const { app, directory, lastMessage } = await staged();
  settingsOf('sourceControl').set({ path: ['trailersRemovedOnCommit'], value: ['SIGNED-OFF-BY'] });

  const amended = app.ask('sourceControl', 'amend', { directory, message: MESSAGE }, asWindow);

  await answered(amended);
  expect(await lastMessage()).toBe('feat: a thing\n\nWhy it is done.\n\nCo-authored-by: Agent <agent@example.com>');
});

it('tells the window the trailers of the message it names, and takes the one it names out of that message', async () => {
  const { app, directory } = await staged();
  const message = 'feat: a thing\n\nCo-authored-by: A <a@example.com>\nCo-authored-by: B <b@example.com>';

  const read = app.ask('sourceControl', 'readTrailers', { directory, message }, asWindow);
  expect(await answered(read)).toEqual([
    { key: 'Co-authored-by', value: 'A <a@example.com>' },
    { key: 'Co-authored-by', value: 'B <b@example.com>' },
  ]);

  const removed = app.ask(
    'sourceControl',
    'removeTrailer',
    { directory, message, trailer: { key: 'Co-authored-by', value: 'A <a@example.com>' } },
    asWindow,
  );
  expect(await answered(removed)).toBe('feat: a thing\n\nCo-authored-by: B <b@example.com>');
});
