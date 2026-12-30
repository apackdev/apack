// Which release an app or a command line installs, out of a list like the one that GitHub has, and that a file of it is the
// one that was published.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  downloadVerified,
  isNewerRelease,
  listAppReleases,
  pickAppRelease,
  releasePage,
  type Release,
} from '../../src/app-releases/index.ts';

const asset = (name: string) => ({ name, browser_download_url: `https://example.test/${encodeURIComponent(name)}`, size: 1 });
const release = (
  version: string,
  { prerelease = false, product = 'apack', checksum = true, draft = false, fileVersion = version, end = 'mac-arm64.zip' } = {},
): Release => {
  const file = `${product}-${fileVersion}-${end}`;
  return { tag_name: `v${version}`, draft, prerelease, assets: [asset(file), ...(checksum ? [asset(`${file}.sha256`)] : [])] };
};
const beta = (version: string, options = {}) => release(version, { prerelease: true, product: 'apack-Beta', ...options });

describe('pickAppRelease', () => {
  it('takes the newest production release for the production channel', () => {
    const picked = pickAppRelease([release('0.3.14'), release('0.4.1'), release('0.4.0')], 'production');

    expect(picked).toMatchObject({ version: '0.4.1', tag: 'v0.4.1', file: { name: 'apack-0.4.1-mac-arm64.zip' } });
  });

  /**
   * The channels do not see each other's releases: a beta is always a higher version than the production release it came
   * from, so a picker that merely sorted would put every production user on beta.
   */
  it('leaves a prerelease to the beta channel, and a release to production', () => {
    const published = [beta('0.4.2-beta.1'), release('0.4.1')];

    expect(pickAppRelease(published, 'production')?.version).toBe('0.4.1');
    expect(pickAppRelease(published, 'beta')?.version).toBe('0.4.2-beta.1');
    // Whatever the page says of it, a prerelease version is none that production installs
    expect(pickAppRelease([release('0.4.2-beta.1')], 'production')).toBeNull();
  });

  // Each channel's release files carry its own product name, so a release holding only the other's is no answer
  it("ignores a release whose file is the other channel's build", () => {
    expect(pickAppRelease([release('0.4.1', { product: 'apack-Beta' })], 'production')).toBeNull();
    expect(pickAppRelease([beta('0.4.1', { product: 'apack' })], 'beta')).toBeNull();
  });

  // Each platform's workflow uploads separately, so the newest release can lack its checksum while it is published
  it('passes over a newer release without its checksum, but never substitutes for a requested version', () => {
    const published = [release('0.4.2', { checksum: false }), release('0.4.1')];

    expect(pickAppRelease(published, 'production')?.version).toBe('0.4.1');
    expect(pickAppRelease(published, 'production', { version: '0.4.2' })).toBeNull();
    expect(pickAppRelease(published, 'production', { version: '0.4.1' })?.version).toBe('0.4.1');
    expect(pickAppRelease(published, 'production', { version: '0.3.14' })).toBeNull();
  });

  it('refuses a production file of another version than its release', () => {
    expect(pickAppRelease([release('0.4.1', { fileVersion: '0.4.0' })], 'production')).toBeNull();
  });

  it('ignores a draft', () => {
    expect(pickAppRelease([release('0.9.0', { draft: true }), release('0.4.1')], 'production')?.version).toBe('0.4.1');
  });

  // A beta promoted from a production build carries that build's version in the zip, not the tag's
  it('reports the version the file names rather than the tag', () => {
    const promoted = [beta('0.5.0-beta.0', { fileVersion: '0.5.0' })];

    expect(pickAppRelease(promoted, 'beta')).toMatchObject({ version: '0.5.0', tag: 'v0.5.0-beta.0' });
  });

  it('answers nothing when the channel has published nothing', () => {
    expect(pickAppRelease([], 'production')).toBeNull();
  });

  it("finds each platform's own file, and passes over a release that has only another's", () => {
    const published = [release('0.4.2', { end: 'win-x64.exe' }), release('0.4.1', { end: 'linux-x86_64.AppImage' }), release('0.4.0')];

    expect(pickAppRelease(published, 'production', { platform: 'win32' })?.version).toBe('0.4.2');
    expect(pickAppRelease(published, 'production', { platform: 'linux' })?.version).toBe('0.4.1');
    expect(pickAppRelease(published, 'production')?.version).toBe('0.4.0');
  });

  /**
   * What the public page held on 2026-12-29, before the first release under this name: the app under the one it had before,
   * the newest marked as the latest, and a release of the packages that a pack is built with. An app of version 0.3.14 that
   * took one of them would replace itself with another program.
   */
  it('takes no release of before the app had this name, nor one of its packages', () => {
    const named = (tag_name: string, ...names: string[]): Release => ({
      tag_name,
      draft: false,
      prerelease: false,
      assets: names.map(asset),
    });
    const page = [
      named(
        'toolchain-4d3ad7b9a43355cda3c0d6d33b859048895d7cca',
        'apackdev-cli-0.1.0.tgz',
        'apackdev-sdk-0.1.0.tgz',
        'pack-release-evidence.mjs',
        'toolchain.json',
      ),
      named('v0.3.14', 'AgentBuddy-0.3.14-mac-arm64.dmg', 'AgentBuddy-0.3.14-mac-arm64.zip'),
      named('v0.3.13', 'AgentBuddy-0.3.13-mac-arm64.dmg', 'AgentBuddy-0.3.13-mac-arm64.zip', 'AgentBuddy-0.3.13-win-x64.exe'),
    ];

    for (const channel of ['production', 'beta'] as const) {
      for (const platform of ['darwin', 'win32', 'linux'] as const) expect(pickAppRelease(page, channel, { platform })).toBeNull();
    }
    expect(pickAppRelease([release('0.4.0'), ...page], 'production')?.version).toBe('0.4.0');
  });
});

describe('isNewerRelease', () => {
  it.each([
    ['0.4.1', '0.4.0', true],
    ['0.4.0', '0.4.0', false],
    ['0.3.14', '0.4.0', false],
    ['0.5.0-beta.2', '0.5.0-beta.1', true],
    // What a beta becomes once it is released
    ['0.5.0', '0.5.0-beta.2', true],
    ['0.5.0-beta.2', '0.5.0', false],
  ])('says of %s over %s: %s', (version, installed, isNewer) => {
    expect(isNewerRelease({ version }, installed)).toBe(isNewer);
  });
});

it('gives a release its page, whatever its tag is called', () => {
  expect(releasePage({ tag: 'v0.4.1' })).toBe('https://github.com/apackdev/apack/releases/tag/v0.4.1');
  expect(releasePage({ tag: '../../x?y' })).toBe('https://github.com/apackdev/apack/releases/tag/..%2F..%2Fx%3Fy');
});

describe('listAppReleases', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  /** GitHub with this many releases, and what it was asked */
  function github(count: number) {
    const all = Array.from({ length: count }, (_, at) => ({ tag_name: `v0.0.${count - at}`, assets: [] }));
    const fetched = vi.fn(async (url: string, _init: { headers: Record<string, string> }) => {
      const page = Number(new URL(url).searchParams.get('page'));
      return new Response(JSON.stringify(all.slice((page - 1) * 100, page * 100)));
    });
    vi.stubGlobal('fetch', fetched);
    return fetched;
  }

  it('reads page after page until one is not full', async () => {
    const fetched = github(230);

    expect(await listAppReleases({ isAnonymous: true })).toHaveLength(230);
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(
      [1, 2, 3].map((page) => `https://api.github.com/repos/apackdev/apack/releases?per_page=100&page=${page}`),
    );
  });

  it('says nothing of the person when the app asks, whatever token there is', async () => {
    vi.stubEnv('GITHUB_TOKEN', 'secret-value');
    const fetched = github(1);

    await listAppReleases({ isAnonymous: true });
    expect(fetched.mock.calls[0]![1].headers).toEqual({ Accept: 'application/vnd.github+json', 'User-Agent': 'apack' });
    await listAppReleases({ isAnonymous: false });
    expect(fetched.mock.calls[1]![1].headers.Authorization).toBe('Bearer secret-value');
  });
});

describe('downloadVerified', () => {
  let folder: string;
  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'app-download-'));
  });
  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

  const file = { name: 'apack-0.4.0-mac-arm64.zip', browser_download_url: 'https://example.test/app', size: 8 };
  const checksum = { name: `${file.name}.sha256`, browser_download_url: 'https://example.test/sum', size: 1 };
  // Of the text `whatever`, as `shasum` prints it
  const PUBLISHED = `85738f8f9a7f1b04b5329c590ebcb9e425925c6d0984089c43a022de4f19c281  ${file.name}\n`;
  const answering = (text: readonly string[]) => async (url: string) =>
    Readable.from(url.endsWith('/sum') ? [PUBLISHED] : text.map(Buffer.from));

  it('writes the file and says how far it is', async () => {
    const parts: number[] = [];
    const to = path.join(folder, 'app.zip');

    await downloadVerified({ file, checksum, to, download: answering(['what', 'ev', 'er']), onProgress: (part) => parts.push(part) });

    expect(fs.readFileSync(to, 'utf8')).toBe('whatever');
    expect(parts).toEqual([0.5, 0.75, 1]);
  });

  it('refuses a file that is not the one that was published', async () => {
    await expect(downloadVerified({ file, checksum, to: path.join(folder, 'app.zip'), download: answering(['whatEver']) })).rejects.toThrow(
      "The download of apack-0.4.0-mac-arm64.zip is damaged: its checksum isn't the one that was published",
    );
  });

  it('asks for the files that the release names, and says what GitHub answered to one that is gone', async () => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => new Response('', { status: 404 }));
    vi.stubGlobal('fetch', fetched);
    try {
      await expect(downloadVerified({ file, checksum, to: path.join(folder, 'app.zip') })).rejects.toThrow('GitHub answered 404');
      expect(fetched.mock.calls[0]).toEqual([checksum.browser_download_url, { headers: { 'User-Agent': 'apack' }, signal: undefined }]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
