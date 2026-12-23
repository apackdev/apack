// What the windows hear of the code surface is news with no listing on it: what one of them asks for is its answer alone.
// Reading a file is the commonest ask the code surface makes, and on a broadcast it would open in every window's editor.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { testRootEvents } from '@apackdev/sdk/testing';
import { startApp } from '@apackdev/testing/harness';

const CODE = 'default-setup/code';
const MAIN = 'c-main';

/** The code system running over a folder of its own, and what windows are told of its surface from here on */
async function working() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-answers-'));
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  const app = await startApp({ systems: ['code'] });
  await app.connect();
  const told: Array<{ type: string; client?: string }> = [];
  onTestFinished(
    testRootEvents.onOutgoing(({ to, event }, client) => {
      if (to === CODE) told.push({ type: event.type, client });
    }),
  );
  return { app, dir, told };
}

it('answers a file read, and tells no window of it', async () => {
  const { app, dir, told } = await working();
  const file = path.join(dir, 'notes.md');
  fs.writeFileSync(file, 'hello');
  await app.send('code', { type: 'SET_BASE_DIRECTORY', path: dir });
  await app.settle();
  told.length = 0;

  expect(await app.ask('code', { type: 'explorer.READ_FILE', path: file }, { client: MAIN })).toMatchObject({
    ok: true,
    value: { content: 'hello' },
  });
  await app.settle();
  expect(told).toEqual([]);
});

it("tells every window of a move, without a listing, and answers what a window's code surface starts from", async () => {
  const { app, dir, told } = await working();
  await app.send('code', { type: 'SET_BASE_DIRECTORY', path: dir });
  await app.send('code', { type: 'SEND_STATE' });
  await app.settle();
  expect(told, 'publishing sends nothing').toEqual([{ type: 'BASE_DIRECTORY_CHANGED', client: undefined }]);

  told.length = 0;
  expect(await app.ask('code', { type: 'GET_CODE_START' }, { client: MAIN })).toMatchObject({ ok: true, value: { baseDirectory: dir } });
  await app.settle();
  expect(told).toEqual([]);
});
