// The host `application` system keeps the app shell's state: which surfaces' tabs the user showed or hid, and
// the surface last open. It stores them in AppState, and tells the application surface the visibility again whenever
// a choice or a pack's defaults change, so every window agrees.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { system as createStateSystem, type EventsOf } from '@apackdev/state';
import { defectGuard } from '@apackdev/state/testing';
import { isState } from '@apackdev/sdk/framework';
import { resetTestData } from '@apackdev/sdk/testing';
import '../../packs/runtime/test-host.ts';
import { appState } from '../../../src/app-state/index.ts';
import { createApplicationSystem } from '../../../src/features/application/be/system.ts';

type SentMessage = { to: string; event: { type: string; [key: string]: unknown } };

let stop: (() => void) | undefined;

/** The application system over features whose tabs show by default as `defaults` says, and what it sends to surfaces */
function runApplicationSystem(defaults: Record<string, boolean> = {}) {
  const sent: SentMessage[] = [];
  const guard = defectGuard();
  const sys = createStateSystem({ side: 'backend', onDefect: guard.onDefect });
  sys.attach({
    tell: (to, event) => {
      sent.push({ to, event: event as SentMessage['event'] });
    },
    ask: (_to, _name, _args, _progress, done) => {
      done({ ok: false, failure: { kind: 'unavailable', message: 'unused' } });
      return () => {};
    },
    follow: (_feature, _view, _args, _updated, failed) => {
      failed({ kind: 'unavailable', message: 'unused' });
      return { stop: () => {} };
    },
  });
  const stateDef = createApplicationSystem({ surfaceDefaults: () => defaults });
  expect(isState(stateDef)).toBe(true);
  const handle = sys.start('host/application', stateDef);
  stop = () => {
    sys.stop();
    guard.assertNone();
    guard[Symbol.dispose]();
    stop = undefined;
  };
  return {
    send: (event: EventsOf<typeof stateDef>) => sys.send(handle, event),
    visibilitySent: () => sent.filter((message) => message.event.type === 'SURFACE_VISIBILITY_UPDATED'),
    stop: () => stop?.(),
  };
}

beforeEach(() => resetTestData());
afterEach(() => stop?.());

describe('the host application system', () => {
  it('records a tab shown or hidden, and sends the visibility, defaults included, to the application surface', () => {
    const app = runApplicationSystem({ 'default-setup/code': false, 'default-setup/flows': true });

    app.send({ type: 'SET_SURFACE_VISIBILITY', surface: 'default-setup/flows', visible: false });

    expect(appState.get().surfaceVisibility).toEqual({ 'default-setup/flows': false });
    expect(app.visibilitySent()).toEqual([
      {
        to: 'host/application',
        event: { type: 'SURFACE_VISIBILITY_UPDATED', surfaceVisibility: { 'default-setup/code': false, 'default-setup/flows': false } },
      },
    ]);
  });

  it('records the surface last open', () => {
    const app = runApplicationSystem();

    app.send({ type: 'SET_LAST_ACTIVE_SURFACE', surface: 'default-setup/threads' });

    expect(appState.get().lastActiveSurface).toBe('default-setup/threads');
  });

  // A bare id names no surface, so nothing could ever read the choice back
  it('ignores a surface id that is not a ref', () => {
    const app = runApplicationSystem();

    app.send({ type: 'SET_SURFACE_VISIBILITY', surface: 'notes', visible: false });
    app.send({ type: 'SET_LAST_ACTIVE_SURFACE', surface: 'threads' });

    expect(appState.get()).toMatchObject({ surfaceVisibility: {} });
    expect(appState.get().lastActiveSurface).toBeUndefined();
    expect(app.visibilitySent()).toEqual([]);
  });

  it("sends the visibility when asked to publish, since a pack brings or takes its features' defaults", () => {
    const app = runApplicationSystem({ 'memo-pack/memos': false });

    app.send({ type: 'SEND_STATE' });

    expect(app.visibilitySent()).toEqual([
      {
        to: 'host/application',
        event: expect.objectContaining({ surfaceVisibility: { 'memo-pack/memos': false } }),
      },
    ]);
  });
});
