/**
 * Tests for `encodeProjectPath` — the cwd-to-bucket encoder used by
 * `claudeCode.sessions.list()`.
 *
 * This must match the CLI's `sanitizePath` algorithm exactly (see
 * `src/utils/sessionStoragePortable.ts:311` in the leaked source) or the
 * wrapper silently returns empty session lists for any real project.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeProjectPath, listAll, MAX_SANITIZED_LENGTH } from '#features/code/be/services/claude-code/sessions.ts';

describe('encodeProjectPath', () => {
  it('replaces forward slashes with dashes', () => {
    expect(encodeProjectPath('/Users/foo/app')).toBe('-Users-foo-app');
  });

  it('replaces dots with dashes (the bug that prompted F1)', () => {
    // The old impl only touched slashes, so this would have returned
    // `-Users-foo.bar-app` and `sessions.list()` would never find the bucket.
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

  it('returns the sanitized string untouched when exactly at the length cap', () => {
    const cwd = '/' + 'a'.repeat(MAX_SANITIZED_LENGTH - 1); // leading / becomes -
    const out = encodeProjectPath(cwd);
    // Exactly cap chars, no hash appended, no truncation.
    expect(out.length).toBe(MAX_SANITIZED_LENGTH);
    expect(out).toBe('-' + 'a'.repeat(MAX_SANITIZED_LENGTH - 1));
  });

  it('truncates + hashes when the sanitized string exceeds the cap', () => {
    const cwd = '/' + 'a'.repeat(MAX_SANITIZED_LENGTH + 50); // way over the limit
    const out = encodeProjectPath(cwd);
    // Length = cap + `-` + djb2 base-36 hash (at most 7 chars for uint32)
    expect(out.length).toBeGreaterThan(MAX_SANITIZED_LENGTH);
    expect(out.length).toBeLessThanOrEqual(MAX_SANITIZED_LENGTH + 1 + 8);
    // First MAX chars are still the sanitized prefix.
    expect(out.startsWith('-' + 'a'.repeat(MAX_SANITIZED_LENGTH - 1))).toBe(true);
    // Middle separator.
    expect(out[MAX_SANITIZED_LENGTH]).toBe('-');
  });

  it('produces the same hash suffix for the same input (deterministic)', () => {
    const cwd = '/' + 'x'.repeat(MAX_SANITIZED_LENGTH + 10);
    expect(encodeProjectPath(cwd)).toBe(encodeProjectPath(cwd));
  });

  it('matches the real on-disk fixture', () => {
    // Real directory name that exists under ~/.claude/projects/ on this
    // developer machine (and in CI after a first successful claude run).
    expect(encodeProjectPath('/Users/spankyed/Develop/Projects/apack')).toBe('-Users-spankyed-Develop-Projects-apack');
  });
});

// The bucket's name can't be read back: every character that is not a letter or a digit is written as `-`
describe('listAll', () => {
  let configFolder: string;

  beforeEach(async () => {
    configFolder = await mkdtemp(join(tmpdir(), 'claude-sessions-'));
    vi.stubEnv('CLAUDE_CONFIG_DIR', configFolder);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(configFolder, { recursive: true, force: true });
  });

  async function saveSession(cwd: string, id: string, lines: readonly object[]) {
    const bucket = join(configFolder, 'projects', encodeProjectPath(cwd));
    await mkdir(bucket, { recursive: true });
    await writeFile(join(bucket, `${id}.jsonl`), lines.map((line) => JSON.stringify(line)).join('\n'));
  }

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
