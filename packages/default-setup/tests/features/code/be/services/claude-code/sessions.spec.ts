/**
 * How the sessions of a working directory are found in the CLI's own files. The
 * folder has to be named as the CLI names it ("Where transcripts are stored" in its
 * documentation): under any other name a project reads as one without sessions.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeProjectPath, list, listAll } from '#features/code/be/services/claude-code/sessions.ts';

describe('encodeProjectPath', () => {
  it('replaces forward slashes with dashes', () => {
    expect(encodeProjectPath('/Users/foo/app')).toBe('-Users-foo-app');
  });

  it('replaces dots with dashes', () => {
    expect(encodeProjectPath('/Users/foo.bar/app')).toBe('-Users-foo-bar-app');
  });

  it('replaces every non-alphanumeric char including spaces and colons', () => {
    expect(encodeProjectPath('/Users/My Project/src')).toBe('-Users-My-Project-src');
    // In a JS string literal `C:\\Users\\foo\\app` is C + : + \ + Users + \ + foo + \ + app.
    // Colon and each backslash each map to a single `-`.
    expect(encodeProjectPath('C:\\Users\\foo\\app')).toBe('C--Users-foo-app');
  });

  it('replaces unicode with dashes (single replacement per char)', () => {
    expect(encodeProjectPath('/résumé/app')).toBe('-r-sum--app');
  });

  it('passes through all-alphanumeric inputs unchanged', () => {
    expect(encodeProjectPath('abc123XYZ')).toBe('abc123XYZ');
  });
});

let configFolder: string;

beforeEach(async () => {
  configFolder = await mkdtemp(join(tmpdir(), 'claude-sessions-'));
  vi.stubEnv('CLAUDE_CONFIG_DIR', configFolder);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(configFolder, { recursive: true, force: true });
});

async function saveSession(cwd: string, id: string, lines: readonly object[], folder = encodeProjectPath(cwd)) {
  const bucket = join(configFolder, 'projects', folder);
  await mkdir(bucket, { recursive: true });
  await writeFile(join(bucket, `${id}.jsonl`), lines.map((line) => JSON.stringify(line)).join('\n'));
}

describe('list', () => {
  /** The first 200 characters of a folder's name, which is what the CLI keeps of a longer one before the hash */
  const cutName = (cwd: string) => encodeProjectPath(cwd).slice(0, 200);
  const deep = `/Users/me/${'nested/'.repeat(40)}`;

  it('finds the sessions of a directory whose name the CLI cut, whatever hash it wrote after it', async () => {
    const cwd = `${deep}app`;
    await saveSession(cwd, 'session-1', [{ type: 'user', cwd }], `${cutName(cwd)}-1k9xq2`);

    expect(await list({ cwd })).toMatchObject([{ id: 'session-1', cwd }]);
  });

  it('keeps two directories cut to one name apart', async () => {
    await saveSession(`${deep}one`, 'of-one', [{ type: 'user', cwd: `${deep}one` }], `${cutName(deep)}-aaaa`);
    await saveSession(`${deep}two`, 'of-two', [{ type: 'user', cwd: `${deep}two` }], `${cutName(deep)}-bbbb`);

    expect(await list({ cwd: `${deep}two` })).toMatchObject([{ id: 'of-two' }]);
    expect(await list({ cwd: `${deep}three` })).toEqual([]);
  });
});

// The bucket's name can't be read back: every character that is not a letter or a digit is written as `-`
describe('listAll', () => {
  it.each(['/Users/me/my-app', '/Users/me/site.com', '/Users/me/my_app', '/Users/me/My Project', 'C:\\Users\\me\\app', '/tmp/"quoted"'])(
    'gives a session of %s the folder it was recorded in',
    async (cwd) => {
      await saveSession(cwd, 'session-1', [
        { type: 'summary', summary: 'A title' },
        { type: 'user', cwd, message: { role: 'user', content: 'hi' } },
      ]);

      expect(await listAll()).toMatchObject([{ id: 'session-1', cwd }]);
    },
  );

  it('tells two folders written as one bucket apart', async () => {
    await saveSession('/Users/me/my-app', 'dashed', [{ type: 'user', cwd: '/Users/me/my-app' }]);
    await saveSession('/Users/me/my.app', 'dotted', [{ type: 'user', cwd: '/Users/me/my.app' }]);

    const folders = Object.fromEntries((await listAll()).map((session) => [session.id, session.cwd]));
    expect(folders).toEqual({ dashed: '/Users/me/my-app', dotted: '/Users/me/my.app' });
  });

  it('finds the folder after a first message longer than one read, and is not misled by one a message quotes', async () => {
    const cwd = '/Users/me/my-app';
    await saveSession(cwd, 'session-1', [
      { type: 'file-history-snapshot', snapshot: 'x'.repeat(200_000) },
      { type: 'user', message: { role: 'user', content: 'see {"cwd":"/elsewhere"}', cwd: '/nested' }, cwd },
    ]);

    expect(await listAll()).toMatchObject([{ cwd }]);
  });

  it('gives no folder for a session that recorded none', async () => {
    await saveSession('/Users/me/my-app', 'session-1', [{ type: 'summary', summary: 'A title' }]);

    const [session] = await listAll();
    expect(session).toMatchObject({ id: 'session-1' });
    expect(session!.cwd).toBeUndefined();
  });
});
