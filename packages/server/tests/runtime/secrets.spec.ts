// The user's API keys in the running server, over the app's own stores: what a pack sees of them, what resetting the
// app's data does with them, and logs and error reports that redact them. What the app does when a window asks it to
// change them is the host's (`packages/host/tests/features/secrets/commands.spec.ts`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import { secretsStore } from '@apackdev/host/secrets';
import type { Message } from '@apackdev/sdk/events';
import { createLogger, reportError } from '@apackdev/sdk/logger';
import { _getSecretsFilePath } from '@apackdev/sdk/utils';
import type { EARS } from '@elmdb/ears';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startApp } from '../../src/runtime/index.ts';
import { rootEvents } from '../../src/transport/emitter.ts';
import { useDataDir } from '../_support/data-dir.ts';

const logDir = path.join(useDataDir('secrets'), 'logs');
vi.stubEnv('APACK_LOG_DIR', logDir);
// The app prints with the methods the console has when it starts
const original = {
  log: vi.spyOn(console, 'log').mockImplementation(() => {}),
  warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
  error: vi.spyOn(console, 'error').mockImplementation(() => {}),
};
const app = await startApp();
afterAll(async () => {
  await app.stop();
  vi.restoreAllMocks();
});
const { engine, services } = app;

const KEY = 'sk-proj-SPECKEY1234567890abcdefghij';

beforeEach(() => secretsStore.clearAll());

describe('the app’s services', () => {
  it('give packs what is known of a key, without its value', () => {
    secretsStore.add('anthropic', 'Work', 'sk-ant-api03-1234567890abcdef');
    expect(services.secrets.list()).toEqual([expect.objectContaining({ provider: 'anthropic', label: 'Work', selected: true })]);
    expect(JSON.stringify(services.secrets.list())).not.toContain('sk-ant');
    expect('value' in services.secrets.list()[0]).toBe(false);
  });

  it('delete the stored keys when the app’s data is reset, once the database is emptied', async () => {
    secretsStore.add('openai', 'Work', KEY);
    engine.transact(() =>
      engine.create('SavedQuery', { id: 'SavedQuery-before-reset' as EARS.EntityId, name: 'gone by then', kind: 'query', code: '' }),
    );
    const rowAtChange: boolean[] = [];
    const stop = secretsStore.onChange(() => rowAtChange.push(engine.getRow('SavedQuery-before-reset' as EARS.EntityId) !== undefined));
    try {
      await services.appData.reset();
    } finally {
      stop();
    }
    expect(services.secrets.list()).toEqual([]);
    expect(rowAtChange).toEqual([false]);
  });

  it.each([
    ['is not JSON', '{"format": 1, "secrets": [tru'],
    ['is in a format the store does not know', JSON.stringify({ format: 99, secrets: [] })],
  ])('reset the app’s data when the stored keys file %s, and delete it', async (_name, contents) => {
    fs.writeFileSync(_getSecretsFilePath(), contents);
    await expect(services.appData.reset()).resolves.toBeUndefined();
    expect(fs.existsSync(_getSecretsFilePath())).toBe(false);
    expect(services.secrets.list()).toEqual([]);
  });
});

describe('logs and error reports', () => {
  /** What the app prints with the console's `method` while `run` runs, and the log events of that time */
  function heard(method: 'log' | 'error', run: () => void) {
    const logged: Array<Record<string, unknown>> = [];
    const stop = rootEvents.onLog((event) => {
      logged.push(event);
    });
    original[method].mockClear();
    try {
      run();
    } finally {
      stop();
    }
    return { printed: [...original[method].mock.calls], logged };
  }

  it('redact key-shaped strings and credential fields in every sink', () => {
    const { printed, logged } = heard('error', () => {
      createLogger('spec').error(`Provider said: Incorrect API key provided: ${KEY}`, {
        event: { type: 'UPDATE', value: { apiKey: 'plain-credential', note: `pasted ${KEY}` } },
        error: new Error(`401 for ${KEY}`),
      });
    });

    const file = fs.readFileSync(path.join(logDir, 'app-events.log'), 'utf-8');
    for (const sink of [JSON.stringify(logged), JSON.stringify(printed), file]) {
      expect(sink).not.toContain('SPECKEY');
      expect(sink).not.toContain('plain-credential');
      expect(sink).toContain('[redacted]');
    }
  });

  it('redact what console calls print and capture', () => {
    const { printed, logged } = heard('error', () => {
      console.error(new Error(`401 for ${KEY}`), { apiKey: 'plain-credential', body: `echo ${KEY}` });
    });

    expect(printed).toEqual([[expect.stringContaining('Error: 401 for [redacted]')]]);
    const file = fs.readFileSync(path.join(logDir, 'app-events.log'), 'utf-8');
    for (const sink of [JSON.stringify(logged), JSON.stringify(printed), file]) {
      expect(sink).not.toContain('SPECKEY');
      expect(sink).not.toContain('plain-credential');
      expect(sink).toContain('[redacted]');
    }
  });

  it('print console arguments the way the console does, without changing them', () => {
    const error = Object.assign(new Error('request failed', { cause: new Error('socket hang up') }), { code: 'ECONNRESET' });
    const shared = { label: 'Work' };
    const argument = {
      at: new Date('2026-01-02T03:04:05Z'),
      ids: new Map([['a', 1]]),
      tags: new Set(['x']),
      first: shared,
      second: shared,
      bytes: Buffer.from('hello'),
    };
    let deep: Record<string, unknown> = {};
    const root = deep;
    for (let depth = 0; depth < 20_000; depth++) deep = (deep.next = {}) as Record<string, unknown>;

    const { printed, logged } = heard('log', () => {
      console.log('%s failed:', 'sync', error, argument);
      console.log(root);
    });

    const [[text], [deepText]] = printed as string[][];
    expect(text).toMatch(/^sync failed: Error: request failed/);
    expect(text).toContain("code: 'ECONNRESET'");
    expect(text).toContain('[cause]: Error: socket hang up');
    expect(text).toContain('2026-01-02T03:04:05.000Z');
    expect(text).toContain("Map(1) { 'a' => 1 }");
    expect(text).toContain("Set(1) { 'x' }");
    expect(text).toMatch(/first: \{ label: 'Work' \},\s+second: \{ label: 'Work' \}/);
    expect(text).toContain('<Buffer 68 65 6c 6c 6f>');
    expect(deepText).toContain('[Object]');
    expect(logged.map((event) => event.message)).toEqual([text, deepText]);
    expect(argument.bytes).toBeInstanceOf(Buffer);
    expect(error.message).toBe('request failed');
  });

  it('redact a prefix-less key the app has used this session, wherever it is printed, and leave other long tokens alone', () => {
    // Mistral and Cohere keys have no recognizable shape: the store registers a digest of each value it handles
    const MISTRAL = 'not-a-real-key-with-no-prefix-01';
    const OTHER = 'not-a-real-token-no-prefix-0003';
    secretsStore.add('mistral', 'Work', MISTRAL);
    expect(secretsStore.keyFor('mistral')).toBe(MISTRAL);

    const outgoing: Message[] = [];
    const stopOutgoing = rootEvents.onOutgoing((event) => {
      outgoing.push(event);
    });
    const { printed, logged } = heard('error', () => {
      createLogger('spec').error(`Provider said: Incorrect API key provided: ${MISTRAL} (job ${OTHER})`);
      reportError({ error: new Error(`401 for ${MISTRAL} (job ${OTHER})`), source: 'spec' });
    });
    stopOutgoing();
    const captured = heard('error', () => {
      console.error(`echo ${MISTRAL} (job ${OTHER})`);
    });

    const file = fs.readFileSync(path.join(logDir, 'app-events.log'), 'utf-8');
    for (const sink of [JSON.stringify(logged), JSON.stringify(printed), JSON.stringify(outgoing), JSON.stringify(captured), file]) {
      expect(sink).not.toContain(MISTRAL);
      expect(sink).toContain('[redacted]');
      expect(sink).toContain(OTHER);
    }
  });

  it('redact keys from system error reports', () => {
    const outgoing: Message[] = [];
    const stop = rootEvents.onOutgoing((event) => {
      outgoing.push(event);
    });
    reportError({ error: new Error(`Incorrect API key provided: ${KEY}`), source: 'spec' });
    stop();
    expect(JSON.stringify(outgoing)).not.toContain('SPECKEY');
    expect(JSON.stringify(outgoing)).toContain('[redacted]');
  });
});
