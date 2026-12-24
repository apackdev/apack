// untypedOpenSurface asks the shell to open a surface (OPEN_SURFACE), since only the shell knows whether a pack's frontend
// that could provide it is still loading; the host's shell specs cover what it does with the request. What untypedOpenSurface
// refuses itself is a string that isn't a ref at all.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { untypedOpenSurface, openHelp, openSettings } from '../../src/fe/navigation.ts';
import { bindFeHost, unbindFeHost } from '../../src/runtime/fe-host.ts';

let sent: unknown[];

beforeEach(() => {
  sent = [];
  const stateSystem = {
    read: () => undefined,
    send: (_handle: { ref: string }, event: unknown) => sent.push(event),
    subscribe: () => () => {},
  };
  bindFeHost({
    catalog: {} as never,
    stateSystem: stateSystem as never,
    settings: {} as never,
    prompts: {} as never,
    client: { tell() {}, ask: () => () => {}, watchView: () => () => {} },
    packs: {} as never,
  });
});

afterEach(() => unbindFeHost());

describe('untypedOpenSurface', () => {
  it('asks the shell to open the surface at a ref', () => {
    untypedOpenSurface('memo-pack/memos');
    expect(sent).toEqual([{ type: 'OPEN_SURFACE', surface: 'memo-pack/memos', events: [] }]);
  });

  it('hands the shell the events for the surface, in order, one or several', () => {
    untypedOpenSurface('memo-pack/memos', { type: 'OPEN_MEMO', id: 'm1' });
    untypedOpenSurface('memo-pack/memos', [{ type: 'OPEN_MEMO', id: 'm1' }, { type: 'FOCUS' }]);
    expect(sent).toEqual([
      { type: 'OPEN_SURFACE', surface: 'memo-pack/memos', events: [{ type: 'OPEN_MEMO', id: 'm1' }] },
      { type: 'OPEN_SURFACE', surface: 'memo-pack/memos', events: [{ type: 'OPEN_MEMO', id: 'm1' }, { type: 'FOCUS' }] },
    ]);
  });

  it('refuses a name that is not a ref, rather than resolving it against some pack', () => {
    expect(() => untypedOpenSurface('memos')).toThrow(`"memos" doesn't name a surface`);
    expect(sent).toEqual([]);
  });
});

describe('openSettings', () => {
  const opened = () => sent.map((event) => (event as { surface: string; events: unknown[] }).events[0]);

  it('opens one of the app’s own pages, or the settings of a feature or of a pack’s group', () => {
    openSettings('projects');
    openSettings({ kind: 'feature', featureRef: 'memo-pack/memos' });
    openSettings({ kind: 'pack', packId: 'memo-pack', groupId: 'assistant' });
    expect(sent.map((event) => (event as { surface: string }).surface)).toEqual(['host/settings', 'host/settings', 'host/settings']);
    // A pack may have a group and a feature of the same name
    expect(opened()).toEqual([
      { type: 'PAGE.OPEN', page: 'projects' },
      { type: 'PAGE.OPEN', page: 'features/memo-pack/memos' },
      { type: 'PAGE.OPEN', page: 'packs/memo-pack/assistant' },
    ]);
  });
});

describe('openHelp', () => {
  it('opens Settings and delivers the requested Help target', () => {
    const target = { packId: 'memo-pack', featureId: 'memos' };
    openHelp(target);
    expect(sent).toEqual([{ type: 'OPEN_SURFACE', surface: 'host/settings', events: [{ type: 'HELP.OPEN', target }] }]);
  });

  it('opens the index by default and rejects ambiguous article or feature targets', () => {
    openHelp();
    expect(sent).toEqual([{ type: 'OPEN_SURFACE', surface: 'host/settings', events: [{ type: 'HELP.OPEN', target: {} }] }]);
    expect(() => openHelp({ articleId: 'start' })).toThrow(/packId/);
    expect(() => openHelp({ featureId: 'memos' })).toThrow(/packId/);
    expect(sent).toHaveLength(1);
  });
});
