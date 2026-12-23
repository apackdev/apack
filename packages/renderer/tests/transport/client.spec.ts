// The app shell's client: when it says the shell is connected, and what becomes of what the shell sends, asks and follows.
import { afterEach, expect, it, vi } from 'vitest';
import type { ShellConnection } from '@apackdev/host/fe';
import { feClient } from '@/transport/client';
import { windowCatalog } from '@/runtime/catalog';
import { windowPrompts } from '@/runtime/prompts';
import { windowSettings } from '@/runtime/settings';
import { arrived, mainProcess } from './main-process.ts';

const main = mainProcess();
const logged = vi.fn<(entry: { level: string; source: string; message: string }) => Promise<void>>(async () => {});
Object.assign(window, { electronAPI: { ...main.bridge, rendererLog: { write: logged } } });

let backend: ReturnType<typeof main.connect> | undefined;
const connect = async () => {
  backend = main.connect();
  await arrived();
  return backend;
};
const undo = new Set<() => void>();
afterEach(async () => {
  for (const stop of undo) stop();
  undo.clear();
  backend?.end();
  await arrived();
  for (const notice of windowPrompts.notices.slice()) windowPrompts.dismiss(notice);
  vi.restoreAllMocks();
  logged.mockClear();
});

/** What the shell hears of its connection, in order */
function shell() {
  const heard: unknown[] = [];
  const connection: ShellConnection = {
    onConnected: () => heard.push('connected'),
    onDisconnected: () => heard.push('disconnected'),
    onFailed: (why) => heard.push(['failed', why]),
    onMessage: (message) => heard.push(message),
  };
  const stop = feClient.subscribe(connection);
  undo.add(stop);
  return { heard, stop };
}

const PACKS = 'host/packs catalog';
const SETTINGS = 'host/settings snapshot';
const shown = (value: object) => ({ ok: true, value, commit: 0 });
const packs = shown({ native: [], packs: [], problems: [], sourcePacks: [], running: [] });
const settings = shown({
  snapshot: {
    runId: 'run',
    revision: 0,
    status: 'ready',
    values: { app: { appearance: 'dark', shortcuts: {}, personal: {}, projects: [] }, packs: {}, features: {} },
    catalog: { revision: 0, app: { schema: { type: 'object' }, defaults: {} }, packs: {}, features: {}, dependencies: {} },
  },
});

it('says the shell is connected once the packs and the settings have come, on each connection', async () => {
  const { heard, stop } = shell();
  for (const before of [[], ['connected', 'disconnected']]) {
    const backend = await connect();
    backend.show(SETTINGS, settings);
    await arrived();
    expect(heard).toEqual(before);
    backend.show(PACKS, packs);
    await arrived();
    expect(heard).toEqual([...before, 'connected']);
    if (before.length) continue;
    backend.end();
    await arrived();
    expect([windowCatalog.status(), windowSettings.port.status()]).toEqual(['disconnected', 'disconnected']);
  }
  // The window closes the shell: it hears nothing more, and nothing is followed for it
  stop();
  await arrived();
  expect(backend!.followed.map(({ stopped }) => stopped)).toEqual([true, true]);
  backend!.end();
  await connect();
  expect(heard).toEqual(['connected', 'disconnected', 'connected']);
});

it('does not say so of a connection lost while they were on their way', async () => {
  const { heard } = shell();
  const lost = await connect();
  lost.show(SETTINGS, settings);
  lost.end();
  await arrived();
  const next = await connect();
  next.show(PACKS, packs);
  await arrived();
  expect(heard).toEqual(['disconnected']);
  next.show(SETTINGS, settings);
  await arrived();
  expect(heard).toEqual(['disconnected', 'connected']);
});

it('says why the shell cannot start when the backend has not what it starts from', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { heard } = shell();
  const backend = await connect();
  backend.show(SETTINGS, settings);
  backend.show(PACKS, { ok: false, error: 'The declarations could not be read', commit: 0 });
  await arrived();
  expect(heard).toEqual([['failed', 'The declarations could not be read']]);
});

it('tells the person and the log of a send that is refused, and whoever sent it, but nobody of an answer that is', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const refused = vi.fn();
  feClient.send({ to: 'pack/feature', event: { type: 'NOPE', body: 'the text' } }, refused);
  feClient.send({ to: 'pack/asker', event: { type: 'ANSWER' }, answering: 'c-asked' }, refused);
  const backend = await connect();
  for (const { answer } of backend.asked) answer({ ok: false, failure: { kind: 'BAD_REQUEST', message: 'Unknown event' } });
  await arrived();
  const report = "Couldn't send NOPE to pack/feature: Unknown event";
  expect(windowPrompts.notices).toMatchObject([{ kind: 'error', title: report }]);
  expect(logged.mock.calls.map(([entry]) => entry)).toMatchObject([
    { level: 'error', source: 'fe-client', message: report },
    { message: "Couldn't send ANSWER to pack/asker: Unknown event" },
  ]);
  expect(refused).toHaveBeenCalledTimes(2);
});

it('says which frontend is loaded, and asks whether an entity is there until nobody waits for it', async () => {
  const ready = feClient.packClientReady('example', 'accepted-runtime');
  const exists = feClient.entityExists('Note-1' as never, new AbortController().signal);
  const leaving = new AbortController();
  const left = feClient.entityExists('Note-2' as never, leaving.signal);
  const backend = await connect();
  expect(backend.asked).toMatchObject([
    { to: 'host/packs', name: 'clientReady', args: { packId: 'example', registrationId: 'accepted-runtime' } },
    { to: 'host/application', name: 'entityExists', args: { id: 'Note-1' } },
    { to: 'host/application', name: 'entityExists', args: { id: 'Note-2' } },
  ]);
  leaving.abort(new Error('The page closed'));
  await expect(left).rejects.toThrow('The page closed');
  await arrived();
  expect(backend.asked[2]!.left).toBe(true);

  backend.asked[0]!.answer({ ok: false, failure: { kind: 'failed', message: 'The frontend belongs to an unavailable pack runtime.' } });
  backend.asked[1]!.answer({ ok: true, value: true });
  await expect(ready).rejects.toThrow('unavailable pack runtime');
  await expect(exists).resolves.toBe(true);
});

it('shows a view what the backend shows until it is stopped', async () => {
  const observer = vi.fn();
  const stop = feClient.watchView({ ref: 'pack/feature', view: 'page', args: { id: 'one' } }, observer);
  undo.add(feClient.watchView({ ref: 'pack/feature', view: 'other' }, observer));
  const backend = await connect();
  const update = { ok: true, value: ['one'], commit: 4 };
  backend.show('pack/feature page', update);
  await arrived();
  expect(observer.mock.calls).toEqual([[update]]);
  stop();
  await arrived();
  expect(backend.followed.map(({ view, stopped }) => [view, stopped])).toEqual([
    ['pack/feature page', true],
    ['pack/feature other', false],
  ]);
});

it('shows a view why there will be none', () => {
  const observer = vi.fn();
  feClient.watchView({ ref: 'pack/feature', view: 'page' }, observer);
  main.status({ type: 'api:error', error: 'Max restart attempts reached' });
  expect(observer.mock.calls).toEqual([[{ ok: false, error: 'Max restart attempts reached', commit: 0 }]]);
  main.status({ type: 'api:started', startupId: 'next' });
});
