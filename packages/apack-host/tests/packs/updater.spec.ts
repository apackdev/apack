import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkForUpdates, findLatestRelease } from '../../src/packs/updater.ts';
import { readInstalledPacks, writeInstalledPacks } from '../../src/packs/installed.ts';
import { testPack } from '@apackdev/host/testing';
import { _appDirOf } from '@apackdev/sdk/env';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { writeBuild } from '../../src/testing/builds.ts';

startTestRuntime({ appVersion: '1.0.0' });

const recordedPacks = () => readInstalledPacks();

const INTEGRITY = 'https://github.com/acme/pack/releases/download/';
/** A release as `apack pack export` makes one: beside its archive, what that archive is */
const withIntegrity = (tag: string) => ({
  tag_name: tag,
  assets: [{ name: `p-${tag}.tgz.integrity.json`, browser_download_url: `${INTEGRITY}${tag}` }],
});

function mockReleases(releases: Array<{ tag_name: string; draft?: boolean; prerelease?: boolean }>) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(releases), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('findLatestRelease', () => {
  // GitHub's own prerelease flag, not only the tag: a maintainer can tag `2.0.0` and mark the
  // release pre-release, and going by the tag alone offered it to everyone as a stable update.
  it('skips a release GitHub flags as a prerelease even when its tag looks stable', async () => {
    mockReleases([{ tag_name: 'v2.0.0', prerelease: true }, { tag_name: 'v1.2.0' }]);
    await expect(findLatestRelease('o/r')).resolves.toMatchObject({ version: '1.2.0' });
  });

  it('offers that same release on the beta channel, which takes prereleases', async () => {
    mockReleases([{ tag_name: 'v2.0.0', prerelease: true }, { tag_name: 'v1.2.0' }]);
    await expect(findLatestRelease('o/r', { includePrerelease: true })).resolves.toMatchObject({ version: '2.0.0' });
  });

  const releases = [
    { tag_name: 'v1.2.0' },
    { tag_name: 'v1.10.0-beta.2', prerelease: true },
    { tag_name: 'v1.9.1' },
    { tag_name: 'v2.0.0', draft: true },
    { tag_name: 'nightly' },
  ];

  it('picks the highest stable semver release, ignoring drafts and non-semver tags', async () => {
    const fetchMock = mockReleases(releases);
    expect(await findLatestRelease('acme/pack')).toEqual({ version: '1.9.1', tag: 'v1.9.1' });
    expect(fetchMock).toHaveBeenCalledWith('https://api.github.com/repos/acme/pack/releases?per_page=100', expect.anything());
  });

  it('includes prereleases for the beta channel', async () => {
    mockReleases(releases);
    expect(await findLatestRelease('acme/pack', { includePrerelease: true })).toEqual({ version: '1.10.0-beta.2', tag: 'v1.10.0-beta.2' });
  });

  it('returns null for a bad slug', async () => {
    expect(await findLatestRelease('not-a-slug')).toBeNull();
  });

  it('fails with the cause when GitHub refuses: rate limit, private or missing repository', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response('limited', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1900000000' } }),
      ),
    );
    await expect(findLatestRelease('acme/pack')).rejects.toThrow(/rate limit is used up[\s\S]*set GITHUB_TOKEN/);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Not Found', { status: 404 })),
    );
    await expect(findLatestRelease('acme/pack')).rejects.toThrow(/not found[\s\S]*set GITHUB_TOKEN/);
    // Too many requests too quickly, with quota to spare
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('slow down', { status: 403, headers: { 'x-ratelimit-remaining': '4999', 'retry-after': '60' } })),
    );
    await expect(findLatestRelease('acme/pack')).rejects.toThrow(/rate limiting these requests/);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 401 })),
    );
    await expect(findLatestRelease('acme/pack')).rejects.toThrow(/needs credentials[\s\S]*set GITHUB_TOKEN/);
  });

  it('authenticates with GITHUB_TOKEN and reads private release assets through the API', async () => {
    vi.stubEnv('GITHUB_TOKEN', 'secret');
    try {
      const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
        if (url.endsWith('/releases?per_page=100')) {
          return new Response(
            JSON.stringify([
              {
                tag_name: 'v2.0.0',
                assets: [
                  {
                    name: 'p-2.0.0.tgz.integrity.json',
                    url: 'https://api.github.com/repos/acme/pack/releases/assets/7',
                    browser_download_url: 'https://github.com/x',
                  },
                ],
              },
              {
                tag_name: 'v1.0.0',
                assets: [
                  {
                    name: 'p-1.0.0.tgz.integrity.json',
                    url: 'https://api.github.com/repos/acme/pack/releases/assets/3',
                    browser_download_url: 'https://github.com/y',
                  },
                ],
              },
            ]),
            { status: 200 },
          );
        }
        if (url.endsWith('/assets/7')) return new Response(JSON.stringify({ hostVersion: '>=9.0.0' }), { status: 200 });
        if (url.endsWith('/assets/3')) return new Response(JSON.stringify({ hostVersion: '>=0.1.0' }), { status: 200 });
        return new Response('unexpected', { status: 500 });
      });
      vi.stubGlobal('fetch', fetchMock);
      expect(await findLatestRelease('acme/pack', { hostVersion: '0.4.0' })).toEqual({ version: '1.0.0', tag: 'v1.0.0' });
      expect(
        fetchMock.mock.calls.every(([, init]) => (init?.headers as Record<string, string> | undefined)?.Authorization === 'Bearer secret'),
      ).toBe(true);
      expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
      expect((fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string> | undefined)?.Accept).toBe('application/octet-stream');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  describe('with a hostVersion', () => {
    /** Two releases, and what each says it is: nothing at all is a file that can't be downloaded */
    function mockIntegrity(of: Record<string, { hostVersion?: string }>) {
      const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
        if (url.startsWith('https://api.github.com/')) return Response.json(['v1.2.0', 'v1.9.1'].map(withIntegrity));
        const said = of[url.slice(INTEGRITY.length)];
        return said ? Response.json(said) : new Response('Not Found', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }

    it('skips releases that need a different apack, and gives every request a timeout', async () => {
      const fetchMock = mockIntegrity({ 'v1.9.1': { hostVersion: '>=0.5.0' }, 'v1.2.0': { hostVersion: '>=0.3.0' } });
      expect(await findLatestRelease('acme/pack', { hostVersion: '0.4.2' })).toEqual({ version: '1.2.0', tag: 'v1.2.0' });
      expect(fetchMock).toHaveBeenCalledWith(`${INTEGRITY}v1.9.1`, expect.anything());
      expect(fetchMock.mock.calls.every(([, init]) => (init as RequestInit | undefined)?.signal instanceof AbortSignal)).toBe(true);
    });

    it('offers a release that runs in any apack', async () => {
      mockIntegrity({ 'v1.9.1': {} });
      expect(await findLatestRelease('acme/pack', { hostVersion: '0.4.2' })).toEqual({ version: '1.9.1', tag: 'v1.9.1' });
    });

    it('offers a release that does not say what it needs, and says why it is not sure', async () => {
      mockIntegrity({});
      const unread = await findLatestRelease('acme/pack', { hostVersion: '0.4.2' });
      expect(unread).toMatchObject({ version: '1.9.1', hostVersionUnverified: expect.stringContaining('v1.9.1 was not found') });
      mockReleases([{ tag_name: 'v2.0.0' }]);
      const unsaid = await findLatestRelease('acme/pack', { hostVersion: '0.4.2' });
      expect(unsaid).toMatchObject({ version: '2.0.0', hostVersionUnverified: expect.stringContaining('no .integrity.json') });
    });

    it('returns null when no release supports this apack', async () => {
      mockIntegrity({ 'v1.9.1': { hostVersion: '>=1.0.0' }, 'v1.2.0': { hostVersion: '>=1.0.0' } });
      expect(await findLatestRelease('acme/pack', { hostVersion: '0.4.2' })).toBeNull();
    });
  });
});

describe('checkForUpdates', () => {
  let userDataDir: string;
  const env = { APACK_ENV: process.env.APACK_ENV, APACK_USER_DATA_DIR: process.env.APACK_USER_DATA_DIR };
  beforeEach(() => {
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'updater-'));
    process.env.APACK_ENV = 'test';
    process.env.APACK_USER_DATA_DIR = userDataDir;
  });
  afterEach(() => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(userDataDir, { recursive: true, force: true });
  });

  /** The pack on disk, which is what makes it installed and where its version comes from */
  function installed(id: string, version: string) {
    const dir = path.join(_appDirOf(userDataDir), 'packs', id);
    writeBuild(dir, testPack({ id, version }).manifest);
  }

  it('never fetches or offers remote releases for an app-managed record with a stray remote source', async () => {
    installed('demo-pack', '1.0.0');
    writeInstalledPacks([
      {
        id: 'demo-pack',
        enabled: true,
        updatesWith: 'app',
        shippedRevision: 'a'.repeat(64),
        installedFrom: 'acme/pack',
        availableVersion: '2.0.0',
      },
    ]);
    const fetch = mockReleases([{ tag_name: 'v2.0.0' }]);
    expect(await checkForUpdates()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('checks every time, replacing what an earlier check recorded', async () => {
    installed('demo-pack', '1.0.0');
    writeInstalledPacks([
      { id: 'demo-pack', enabled: true, installedFrom: 'acme/pack', availableVersion: '1.5.0', availableTag: 'v1.5.0' },
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.startsWith('https://api.github.com/')
          ? new Response(JSON.stringify([withIntegrity('v1.2.0')]), { status: 200 })
          : new Response(JSON.stringify({ hostVersion: '>=0.4.0' }), { status: 200 }),
      ),
    );

    expect(await checkForUpdates({ hostVersion: '0.4.0' })).toEqual([
      { packId: 'demo-pack', currentVersion: '1.0.0', availableVersion: '1.2.0', installedFrom: 'acme/pack' },
    ]);
    expect(recordedPacks()[0]).toMatchObject({ availableVersion: '1.2.0', availableTag: 'v1.2.0' });
    expect(recordedPacks()[0].updateCheckError).toBeUndefined();
  });

  it('says so when every newer release needs a newer apack', async () => {
    installed('demo-pack', '1.0.0');
    writeInstalledPacks([{ id: 'demo-pack', enabled: true, installedFrom: 'acme/pack' }]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.startsWith('https://api.github.com/')
          ? new Response(JSON.stringify([withIntegrity('v2.0.0'), withIntegrity('v1.9.0')]), { status: 200 })
          : new Response(JSON.stringify({ hostVersion: '>=9.0.0' }), { status: 200 }),
      ),
    );

    expect(await checkForUpdates({ hostVersion: '0.4.0' })).toEqual([]);
    expect(recordedPacks()[0]).toMatchObject({ updateCheckError: 'No release of acme/pack supports this version of apack (0.4.0)' });
    expect(recordedPacks()[0].availableVersion).toBeUndefined();
  });

  it('records why a check failed and checks again next time', async () => {
    installed('demo-pack', '1.0.0');
    writeInstalledPacks([{ id: 'demo-pack', enabled: true, installedFrom: 'acme/pack' }]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('limited', { status: 429, headers: { 'x-ratelimit-remaining': '0' } })),
    );

    expect(await checkForUpdates({ hostVersion: '0.4.0' })).toEqual([]);
    const entry = recordedPacks()[0];
    expect(entry.updateCheckError).toMatch(/rate limit is used up/);
  });

  it('records a release whose compatibility could not be confirmed', async () => {
    installed('demo-pack', '1.0.0');
    writeInstalledPacks([{ id: 'demo-pack', enabled: true, installedFrom: 'acme/pack' }]);
    mockReleases([{ tag_name: 'v1.2.0' }]);

    expect(await checkForUpdates({ hostVersion: '0.4.0' })).toHaveLength(1);
    expect(recordedPacks()[0].updateCheckError).toMatch(/^Couldn't confirm that version 1\.2\.0 supports this version of apack: /);
  });
});
