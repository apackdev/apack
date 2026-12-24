// A drive session's own connection to the app, over a real tool socket
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { serveToolApp, type ToolApp } from '@apackdev/host/testing/tool-app';
import { connectApiClient } from '../../../src/testing/engine/api-client.ts';

let appDir: string;
let closing: Array<() => Promise<void>>;

beforeEach(() => {
  appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-api-client-'));
  closing = [];
});
afterEach(async () => {
  for (const close of closing.reverse()) await close();
  fs.rmSync(appDir, { recursive: true, force: true });
});

/** A running app that does what `app` says, and a session's connection to it */
async function connected(app: Omit<ToolApp, 'appDir'>) {
  const served = await serveToolApp({ appDir, ...app });
  closing.push(served.close);
  const client = await connectApiClient({ appDir });
  closing.push(client.close);
  return { client, app: served };
}

it('asks a feature, and rejects with why it would not', async () => {
  const { client } = await connected({
    answer: (to, name, args) => {
      if (name === 'refused') throw Object.assign(new Error('Not today'), { kind: 'busy' });
      return { to, name, args };
    },
  });
  expect(await client.ask('demo/panel', 'EXECUTE', { code: '1' })).toEqual({ to: 'demo/panel', name: 'EXECUTE', args: { code: '1' } });
  await expect(client.ask('demo/panel', 'refused', {})).rejects.toMatchObject({ message: 'Not today', kind: 'busy' });
  expect(await client.ask('demo/panel', 'EXECUTE', {}), 'one refusal ends nothing').toMatchObject({ name: 'EXECUTE' });
});

it('tells a system an event, and says so when the app went before that was done', async () => {
  const told: unknown[] = [];
  const { client, app } = await connected({ tell: (to, event) => void told.push([to, event]) });
  await client.send('demo/panel', { type: 'OPEN' });
  expect(told).toEqual([['demo/panel', { type: 'OPEN' }]]);
  await app.close();
  await expect(client.send('demo/panel', { type: 'OPEN' })).rejects.toThrow('closed');
});

it('reads what a view shows now, and follows it no longer', async () => {
  const following = new Set<string>();
  const { client } = await connected({
    answer: () => [...following],
    follow: (feature, view, _args, shown, over) => {
      if (view === 'gone') {
        over({ kind: 'unavailable', message: 'No such view' });
        return { stop: () => {} };
      }
      following.add(view);
      shown(view === 'broken' ? { ok: false, error: 'It threw', commit: 1 } : { ok: true, value: { feature, view }, commit: 1 });
      return { stop: () => void following.delete(view) };
    },
  });
  expect(await client.read('demo/panel', 'rows')).toEqual({ feature: 'demo/panel', view: 'rows' });
  await expect(client.read('demo/panel', 'broken')).rejects.toThrow('It threw');
  await expect(client.read('demo/panel', 'gone')).rejects.toThrow('No such view');
  // One link keeps its order: the app heard each end before this ask
  expect(await client.ask('demo/panel', 'following', {})).toEqual([]);
});

it('says the app has gone, to what waits on it and to what is asked after', async () => {
  const { client, app } = await connected({ answer: () => new Promise(() => {}) });
  const waiting = client.ask('demo/panel', 'forever', {});
  await app.close();
  await expect(waiting).rejects.toMatchObject({ kind: 'disconnected' });
  await expect(client.ask('demo/panel', 'later', {})).rejects.toMatchObject({ kind: 'disconnected' });
  await expect(client.read('demo/panel', 'rows')).rejects.toThrow('closed');
});

it('says it could not reach the app, and why', async () => {
  await expect(connectApiClient({ appDir })).rejects.toThrow(/Couldn't reach the app: No app is running in .*missing/);
  const { app } = await connected({});
  await expect(connectApiClient({ socket: app.address, token: 'another' })).rejects.toThrow("hasn't said the app's token");
});
