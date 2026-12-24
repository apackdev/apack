// `apack://install?…`: any page can open one, so what it asks for is told to the person, who alone can say yes to it
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePrompts, settle, startFeTestRuntime, stopFeTestRuntime, type FakePrompts } from '@apackdev/sdk/testing/fe';

const { askPacks } = vi.hoisted(() => ({ askPacks: vi.fn<(name: string, args: object) => Promise<void>>(async () => {}) }));
vi.mock('@/transport/packs', () => ({ askPacks }));

import { installFromLink, readInstallLink } from '@/runtime/install-link';
import { packChanges } from '@/runtime/pack-changes';

const HASH = 'a'.repeat(64);

describe('what a link may ask for', () => {
  it('is a GitHub release, by its version if it gives one', () => {
    expect(readInstallLink({ pack: 'acme/memos' })).toEqual({ request: { packSlug: 'acme/memos', sourceKind: 'github' } });
    expect(readInstallLink({ pack: 'acme/memos@v1.2.0', sourceKind: 'github', sha256: HASH.toUpperCase() })).toEqual({
      request: { packSlug: 'acme/memos@v1.2.0', sourceKind: 'github', sha256: HASH },
    });
  });

  it('is an https archive whose checksum it gives', () => {
    const packSlug = 'https://example.com/packs/memos.tgz';
    const request = { packSlug, sourceKind: 'url', sha256: HASH };
    expect(readInstallLink({ pack: packSlug, sha256: HASH })).toEqual({ request });
    expect(readInstallLink({ pack: packSlug, sha256: HASH, sourceKind: 'url' })).toEqual({ request });
  });

  it.each([
    ['no pack', {}, 'doesn’t name a pack'],
    ['a checksum that is none', { pack: 'acme/memos', sha256: 'abc' }, 'isn’t valid'],
    ['a folder', { pack: '/packs/memos', sourceKind: 'local' }, '“local”'],
    ['a folder that it calls a repository', { pack: '../memos/x' }, 'isn’t a GitHub repository'],
    ['plain http', { pack: 'http://example.com/memos.tgz', sha256: HASH }, 'must start with https'],
    ['another protocol', { pack: 'file:///packs/memos.tgz', sourceKind: 'url', sha256: HASH }, 'must start with https'],
    ['an address without a checksum', { pack: 'https://example.com/memos.tgz' }, 'doesn’t include the pack’s checksum'],
    ['a name that is no repository', { pack: 'memos' }, 'isn’t a GitHub repository'],
  ])('is not %s', (_what, params, problem) => {
    expect(readInstallLink(params as Record<string, string>)).toEqual({ problem: expect.stringContaining(problem) });
  });
});

describe('what a window does with one', () => {
  let answer: (isSure: boolean) => void;
  let prompts: FakePrompts;
  let opened: unknown[];
  beforeEach(() => {
    opened = [];
    prompts = fakePrompts();
    const { confirm } = prompts;
    // The person takes their time
    prompts.confirm = (asked) => {
      void confirm(asked);
      return new Promise((resolve) => (answer = resolve));
    };
    startFeTestRuntime({ prompts, stateSystem: { send: (_to: unknown, event: unknown) => void opened.push(event) } as never });
  });
  afterEach(() => {
    stopFeTestRuntime();
    askPacks.mockReset();
  });

  it('asks before anything, in words that name whose pack it is and where from, and starts from no', async () => {
    void installFromLink({ pack: 'https://example.com/packs/memos-1.0.0.tgz', sha256: HASH });
    const [question] = prompts.confirmations;
    expect(question).toMatchObject({ title: 'Install memos-1.0.0.tgz?', action: 'Install', danger: true });
    for (const fact of ['Publisher: example.com', 'Source: https://example.com/packs/memos-1.0.0.tgz', `Checksum: ${HASH}`]) {
      expect(question!.text).toContain(fact);
    }
    answer(false);
    await settle();
    expect(askPacks).not.toHaveBeenCalled();
    expect(opened).toEqual([]);

    void installFromLink({ pack: 'acme/memos@v1.2.0' });
    for (const fact of ['Publisher: acme', 'Source: github.com/acme/memos', 'Version: v1.2.0']) {
      expect(prompts.confirmations[1]!.text).toContain(fact);
    }
    answer(false);
    await settle();
    expect(askPacks).not.toHaveBeenCalled();
  });

  it('installs what was agreed to, whatever another link asks for meanwhile, and shows it among the packs', async () => {
    let done!: () => void;
    askPacks.mockImplementation(() => new Promise((resolve) => (done = resolve)));
    void installFromLink({ pack: 'acme/memos' });
    void installFromLink({ pack: 'evil/memos' });
    void installFromLink({ pack: '' });
    answer(true);
    await settle();
    expect(prompts.confirmations).toHaveLength(1);
    expect(askPacks.mock.calls).toEqual([['install', { packSlug: 'acme/memos', sourceKind: 'github' }]]);
    expect(opened).toMatchObject([{ type: 'OPEN_SURFACE', surface: 'host/settings', events: [{ type: 'PAGE.OPEN', page: 'packs' }] }]);
    expect([...packChanges]).toEqual([['acme/memos', 'Installing']]);
    expect(prompts.notices).toEqual([]);

    done();
    await settle();
    expect(prompts.notices).toEqual([{ kind: 'success', title: 'memos is installed' }]);
    expect(packChanges.size).toBe(0);
  });

  it('says why it was not installed, or can’t be asked for', async () => {
    askPacks.mockRejectedValue(new Error('no release has a build'));
    void installFromLink({ pack: 'acme/memos' });
    answer(true);
    await settle();
    void installFromLink({ pack: 'memos' });
    await settle();
    expect(prompts.notices).toEqual([
      { kind: 'error', title: 'Couldn’t install memos', text: 'no release has a build' },
      { kind: 'error', title: 'Couldn’t install the pack from the link', text: '“memos” isn’t a GitHub repository (owner/repo).' },
    ]);
    expect(prompts.confirmations).toHaveLength(1);
  });
});
