// An install asked for from outside the app: `apack://install?pack=…&sourceKind=…&sha256=…`. Any web page can open
// one, so what is held here is that a link by itself installs nothing, and that the user agrees to exactly what it named.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Surface } from '@apackdev/sdk/fe';
import { startFeTestRuntime } from '@apackdev/sdk/testing';
import { createShell, type ShellRuntime } from '../../../../src/fe/index.ts';
import packsMachine, { packsChrome } from '../../../../src/features/packs/fe/machine.ts';
import { installFromProtocol, readInstallLink } from '../../../../src/features/packs/fe/install-url.ts';
import { fakeShell, surface } from '../../application/fe/fakes.ts';

const SHA = 'a'.repeat(64);

describe('what a link may ask for', () => {
  it('takes a GitHub pack, with the checksum it gives', () => {
    expect(readInstallLink({ pack: 'acme/memos' })).toEqual({ request: { packSlug: 'acme/memos', sourceKind: 'github' } });
    expect(readInstallLink({ pack: 'acme/memos@v1.0.0', sourceKind: 'github', sha256: 'A'.repeat(64) })).toEqual({
      request: { packSlug: 'acme/memos@v1.0.0', sourceKind: 'github', sha256: SHA },
    });
  });

  it('takes an https archive whose checksum it carries', () => {
    const pack = 'https://example.com/memos-1.0.0.tgz';
    expect(readInstallLink({ pack, sha256: SHA })).toEqual({ request: { packSlug: pack, sourceKind: 'url', sha256: SHA } });
  });

  it.each([
    ['no pack', {}],
    ['a folder on this computer', { pack: '/Users/someone/Downloads/pack', sourceKind: 'local' }],
    ['a folder named as if it were a repository', { pack: '../../Downloads/pack' }],
    ['a source kind nobody defined', { pack: 'acme/memos', sourceKind: 'ftp' }],
    ['a plain http address', { pack: 'http://example.com/memos.tgz', sha256: SHA }],
    ['an address with nothing to check the download against', { pack: 'https://example.com/memos.tgz' }],
    ['an address with another scheme', { pack: 'file:///tmp/memos.tgz', sourceKind: 'url', sha256: SHA }],
    ['an empty checksum', { pack: 'acme/memos', sha256: '' }],
    ['a checksum of the wrong length', { pack: 'acme/memos', sha256: 'a'.repeat(63) }],
  ])('refuses %s', (_what, params) => {
    expect(readInstallLink(params as Record<string, string>)).toEqual({ problem: expect.any(String) });
  });
});

describe('a link opened', () => {
  let app: ShellRuntime;
  let shell: ReturnType<typeof fakeShell>;
  let unbind: () => void;

  beforeEach(() => {
    const packs = {
      id: 'host/packs',
      label: 'Packs',
      icon: 'Package',
      state: packsMachine,
      chrome: packsChrome,
      canvas: {},
    } as unknown as Surface;
    shell = fakeShell({ surfaces: [surface('notes'), packs] });
    app = createShell(shell.options, { ownsLastActiveSurface: false }).start();
    unbind = startFeTestRuntime({ stateSystem: app.system });
    shell.client.connect();
    shell.client.receive({ to: 'host/application', event: { type: 'CLIENT_CONNECTED', hasOnboarded: true, surfaceVisibility: {} } });
  });
  afterEach(() => {
    app.stop();
    unbind();
  });

  const packsData = () => (app.system.read({ ref: 'host/packs' }) as { data: Record<string, unknown> }).data;
  const answer = (type: 'UI.CONFIRM_INSTALL' | 'UI.DECLINE_INSTALL') => app.sendToSurface('host/packs', { type } as never);
  const installs = () =>
    shell.client.send.mock.calls
      .map(([message]) => (message as { event: Record<string, unknown> }).event)
      .filter((event) => event.type === 'INSTALL_PACK');

  it('shows what it asks for, on the Packs surface, and installs nothing', () => {
    installFromProtocol({ pack: 'acme/memos@v1.0.0', sha256: SHA });

    expect(packsData().reviewingInstall).toEqual({ packSlug: 'acme/memos@v1.0.0', sourceKind: 'github', sha256: SHA });
    expect((app.system.read({ ref: 'host/application' }) as { data: { activeSurfaceId: string } }).data.activeSurfaceId).toBe('host/packs');
    expect(installs()).toEqual([]);
  });

  it('installs what was shown, checksum and all, once the user says yes', () => {
    installFromProtocol({ pack: 'acme/memos@v1.0.0', sha256: SHA });
    answer('UI.CONFIRM_INSTALL');

    expect(installs()).toEqual([{ type: 'INSTALL_PACK', packSlug: 'acme/memos@v1.0.0', sourceKind: 'github', sha256: SHA }]);
    expect(packsData().reviewingInstall).toBeNull();
  });

  it('installs nothing when the user says no', () => {
    installFromProtocol({ pack: 'acme/memos' });
    answer('UI.DECLINE_INSTALL');
    answer('UI.CONFIRM_INSTALL');

    expect(packsData().reviewingInstall).toBeNull();
    expect(installs()).toEqual([]);
  });

  it("can't be swapped for another while the user is deciding", () => {
    installFromProtocol({ pack: 'acme/memos' });
    installFromProtocol({ pack: 'mallory/memos' });
    answer('UI.CONFIRM_INSTALL');

    expect(installs()).toEqual([expect.objectContaining({ packSlug: 'acme/memos' })]);
  });

  it('says why when it is refused', () => {
    installFromProtocol({ pack: '/tmp/pack', sourceKind: 'local' });

    expect(packsData().reviewingInstall).toBeNull();
    expect(packsData().error).toContain('"local" source');
  });
});
