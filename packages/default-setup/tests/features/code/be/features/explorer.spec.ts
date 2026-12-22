// The explorer's asks over a real folder: a file named as git names it is found from the top of its checkout, which
// is above the open folder when that is a folder inside one, and a move of several files is one that happens or not.
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/testing/harness';
import { answered, refused } from '../_support/asks.ts';

const dirs: string[] = [];
let app: Awaited<ReturnType<typeof startApp>> | undefined;
afterEach(async () => {
  await app?.stop();
  app = undefined;
  resetTestData();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const asWindow = { client: 'c-main' };
const ask = (event: { type: string; [field: string]: unknown }) => app!.ask('code', event, asWindow);

function temporaryDirectory(): string {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'explorer-')));
  dirs.push(directory);
  return directory;
}

async function codeOver(directory: string) {
  app = await startApp({ systems: ['code'] });
  await app.connect();
  await app.send('code', { type: 'SET_BASE_DIRECTORY', path: directory });
  await app.settle();
}

describe('a file named as git names it', () => {
  /** A checkout with a file in a folder inside it, `packages/app/a.txt` */
  async function checkout() {
    const top = temporaryDirectory();
    await execFileWhileWorking('git', ['init', '--quiet', top]);
    const inside = path.join(top, 'packages', 'app');
    fs.mkdirSync(inside, { recursive: true });
    const file = path.join(inside, 'a.txt');
    fs.writeFileSync(file, 'one\n');
    return { top, inside, file };
  }

  it('is written where it is, with a folder inside the checkout open', async () => {
    const { inside, file } = await checkout();
    await codeOver(inside);

    const written = await answered(ask({ type: 'explorer.WRITE_FILE', path: 'packages/app/a.txt', content: 'two\n', checkoutOf: inside }));

    expect(written).toEqual({ path: file });
    expect(fs.readFileSync(file, 'utf-8')).toBe('two\n');
    expect(fs.readdirSync(inside)).toEqual(['a.txt']);
  });

  it('is read from where it is, with a folder inside the checkout open or the whole of it', async () => {
    const { top, inside, file } = await checkout();
    await codeOver(inside);

    for (const checkoutOf of [inside, top]) {
      expect(await answered(ask({ type: 'explorer.READ_FILE', path: 'packages/app/a.txt', checkoutOf }))).toMatchObject({
        path: file,
        content: 'one\n',
      });
    }
  });

  it('is found through a link to a folder inside the checkout', async () => {
    const { inside, file } = await checkout();
    const link = path.join(temporaryDirectory(), 'linked');
    fs.symlinkSync(inside, link, 'dir');
    await codeOver(link);

    expect(await answered(ask({ type: 'explorer.READ_FILE', path: 'packages/app/a.txt', checkoutOf: link }))).toMatchObject({ path: file });
  });

  it('is refused where there is no checkout to look in', async () => {
    const directory = temporaryDirectory();
    await codeOver(directory);

    expect(await refused(ask({ type: 'explorer.WRITE_FILE', path: 'a.txt', content: '', checkoutOf: directory }))).toMatchObject({
      kind: 'file',
      code: 'INVALID_PATH',
      message: expect.stringContaining(directory),
    });
    expect(fs.readdirSync(directory)).toEqual([]);
  });
});

it('does not make a file git named again where it is no longer', async () => {
  const top = temporaryDirectory();
  await execFileWhileWorking('git', ['init', '--quiet', top]);
  await codeOver(top);

  const refusal = await refused(ask({ type: 'explorer.WRITE_FILE', path: 'moved/a.txt', content: 'typed', checkoutOf: top }));

  expect(refusal).toMatchObject({ kind: 'file', code: 'NOT_FOUND' });
  expect(fs.readdirSync(top)).toEqual(['.git']);
});

it('moves a folder and what is in it once, when both were picked', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  for (const folder of ['picked', 'into']) fs.mkdirSync(at(folder));
  fs.writeFileSync(at('picked', 'a.txt'), 'a');
  await codeOver(directory);

  const moved = await answered(
    ask({ type: 'explorer.MOVE_FILES', sourcePaths: [at('picked'), at('picked', 'a.txt')], targetDir: at('into') }),
  );

  expect(moved).toEqual({ sourcePaths: [at('picked')], targetDir: at('into'), movedPaths: [at('into', 'picked')] });
  expect(fs.readFileSync(at('into', 'picked', 'a.txt'), 'utf-8')).toBe('a');
});

it('moves none of several files when one of them would land on a file that is there', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  fs.mkdirSync(at('into'));
  for (const file of ['free.txt', 'taken.txt', 'into/taken.txt']) fs.writeFileSync(at(file), file);
  await codeOver(directory);

  const refusal = await refused(
    ask({ type: 'explorer.MOVE_FILES', sourcePaths: [at('free.txt'), at('taken.txt')], targetDir: at('into') }),
  );

  expect(refusal).toMatchObject({ kind: 'file', message: expect.stringContaining(at('into', 'taken.txt')) });
  expect(fs.readdirSync(directory).sort()).toEqual(['free.txt', 'into', 'taken.txt']);
  expect(fs.readFileSync(at('into', 'taken.txt'), 'utf-8')).toBe('into/taken.txt');
});

it('moves none of several files when two of them have one name', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  for (const folder of ['one', 'two', 'into']) fs.mkdirSync(at(folder));
  for (const file of ['one/a.txt', 'two/a.txt']) fs.writeFileSync(at(file), file);
  await codeOver(directory);

  await refused(ask({ type: 'explorer.MOVE_FILES', sourcePaths: [at('one', 'a.txt'), at('two', 'a.txt')], targetDir: at('into') }));

  expect(fs.readdirSync(at('into'))).toEqual([]);
  expect(fs.existsSync(at('one', 'a.txt')) && fs.existsSync(at('two', 'a.txt'))).toBe(true);
});
