// The Logs page reads what the app wrote to disk, by any of its starts, and what it goes on writing.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { settles } from '@apackdev/sdk/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { followLog, openLog } from '../../../src/features/developer/be/log-files.ts';
import type { LogPage, LogRequest } from '../../../src/features/developer/logs.ts';
import { appendCappedLine } from '../../../src/logs.ts';

const NAME = 'app-events.log';
let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'read-log-'));
  file = path.join(dir, NAME);
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

type Fields = { level?: string; source?: string; meta?: unknown; stack?: string; timestamp?: string };
let clock = Date.UTC(2026, 0, 1);
/** A line as the server writes it, a second after the one before */
const line = (message: string, fields: Fields = {}) =>
  `${JSON.stringify({ timestamp: new Date((clock += 1_000)).toISOString(), startupId: 'run-1', level: 'info', message, ...fields })}\n`;
const log = (message: string, fields?: Fields, cap?: number) => appendCappedLine(dir, NAME, line(message, fields), cap);

const open = (request: Partial<LogRequest> = {}) => openLog(file, { limit: 100, ...request });
const read = async (request?: Partial<LogRequest>): Promise<LogPage> => (await open(request).read())!;
const messages = (page: LogPage | undefined) => page?.lines.map(({ message }) => message);

describe('a log', () => {
  it('has the newest line first, and those of the file it replaced behind them', async () => {
    for (const message of ['one', 'two', 'three', 'four', 'five']) log(message, {}, 200);
    expect(fs.existsSync(`${file}.old`)).toBe(true);

    const page = await read();

    const kept = messages(page)!;
    expect(kept.length).toBeGreaterThan(2);
    expect(kept).toEqual(['five', 'four', 'three', 'two', 'one'].slice(0, kept.length));
    expect(page.total).toBe(kept.length);
  });

  it('is empty where the app has written none', async () => {
    const empty = { file, lines: [], matching: 0, levels: { error: 0, warn: 0, info: 0, debug: 0 }, sources: [], total: 0 };
    expect(await read()).toEqual(empty);
    fs.rmSync(dir, { recursive: true });
    expect(await read()).toEqual(empty);
  });

  // Three starts of one byte each put the end of a chunk at every place within a character of three
  it.each([0, 1, 2])('keeps characters whole that the reading comes across in halves (%i)', async (shift) => {
    const words = Array.from({ length: 4_000 }, (_, index) => `${index} ${'漢字'.repeat(20)}`);
    fs.writeFileSync(file, line('x'.repeat(shift)) + words.map((each) => line(each)).join(''));
    expect(fs.statSync(file).size).toBeGreaterThan(2 * 256 * 1024);

    expect(messages(await read({ limit: 4_000 }))).toEqual(words.toReversed());
  });

  it('shows what was begun of the last line of a file that was full', async () => {
    fs.writeFileSync(file, line('one') + line('it went wrong').slice(0, 60));
    log('started again', {}, 1);

    const page = await read();

    expect(page.lines.map(({ message, isPartial }) => [message.slice(0, 13), isPartial])).toEqual([
      ['started again', undefined],
      ['{"timestamp":', true],
      ['one', undefined],
    ]);
  });

  it('gives each line a name that stays when the file is replaced', async () => {
    log('one');
    log('two');
    const before = (await read()).lines;
    log('three', {}, 1);

    const after = (await read()).lines;

    expect(after.slice(1)).toEqual(before);
    expect(new Set(after.map(({ id }) => id)).size).toBe(3);
  });
});

describe('what is written while somebody looks', () => {
  it('is added, and nothing is said when nothing was', async () => {
    log('one');
    const opened = open();
    expect(messages(await opened.read())).toEqual(['one']);
    expect(await opened.read()).toBeUndefined();
    log('two');
    log('three');
    expect(messages(await opened.read())).toEqual(['three', 'two', 'one']);
  });

  it('is shown once its line has an end', async () => {
    log('one');
    const opened = open();
    await opened.read();
    const two = line('two: 漢字');
    const half = Buffer.from(two).length - 5;
    fs.appendFileSync(file, Buffer.from(two).subarray(0, half));
    expect(await opened.read()).toBeUndefined();
    fs.appendFileSync(file, Buffer.from(two).subarray(half));
    expect(messages(await opened.read())).toEqual(['two: 漢字', 'one']);
  });

  it('comes with the rest when the app was stopped within a line and started again', async () => {
    fs.writeFileSync(file, line('one') + line('it went wrong').slice(0, 60));
    const opened = open();
    expect(messages(await opened.read())).toEqual(['one']);
    log('started again');

    const page = await opened.read();

    expect(page!.lines.map(({ message, isPartial }) => [message.slice(0, 13), isPartial])).toEqual([
      ['started again', undefined],
      ['{"timestamp":', true],
      ['one', undefined],
    ]);
    expect(new Set(page!.lines.map(({ id }) => id)).size).toBe(3);
  });

  it('is found in the new file when the old one was full, and no line is there twice', async () => {
    log('one');
    log('two');
    const opened = open();
    await opened.read();
    log('three');
    log('four', {}, 1);

    expect(messages(await opened.read())).toEqual(['four', 'three', 'two', 'one']);
    log('five');
    expect(messages(await opened.read())).toEqual(['five', 'four', 'three', 'two', 'one']);
  });

  // Between opening the one and the other: both names are the same file for that moment
  it('is read once when the file is replaced while it is being opened', async () => {
    log('one');
    fs.linkSync(file, `${file}.old`);
    expect(messages(await read())).toEqual(['one']);
  });

  it('leaves behind what is gone from the disk', async () => {
    log('one');
    const opened = open();
    await opened.read();
    log('two', {}, 1);
    log('three', {}, 1);

    const page = await opened.read();

    expect(messages(page)).toEqual(['three', 'two']);
    expect(page).toMatchObject({ total: 2, levels: { info: 2 } });
  });

  it('starts over when somebody emptied the file, and when it is there again', async () => {
    log('a longer line than the next one is');
    const opened = open();
    await opened.read();
    fs.writeFileSync(file, line('two'));
    expect(messages(await opened.read())).toEqual(['two']);
    fs.rmSync(file);
    expect(messages(await opened.read())).toEqual([]);
    expect(await opened.read()).toBeUndefined();
    log('three');
    expect(messages(await opened.read())).toEqual(['three']);
  });
});

describe('what a page asks for', () => {
  beforeEach(() => {
    log('Started', { source: 'host/packs' });
    log('Slow flow', { level: 'warn', source: 'flows', meta: { ms: 900 } });
    log('Flow failed', { level: 'error', source: 'flows', stack: 'Error: x\n    at runFlow' });
    log('Ran tests', { source: 'action:Run tests' });
    log('Noise', { level: 'debug', source: 'app-events' });
  });

  it('levels: counted all the same, so each says what choosing it would show', async () => {
    const page = await read({ levels: ['error', 'warn'] });
    expect(messages(page)).toEqual(['Flow failed', 'Slow flow']);
    expect(page).toMatchObject({ matching: 2, levels: { error: 1, warn: 1, info: 2, debug: 1 }, total: 5 });
  });

  it('words: in the message, its source, its data and its stack', async () => {
    expect(messages(await read({ text: 'flow' }))).toEqual(['Flow failed', 'Slow flow']);
    expect(messages(await read({ text: 'flows -900' }))).toEqual(['Flow failed']);
    expect(messages(await read({ text: 'runflow' }))).toEqual(['Flow failed']);
    expect(messages(await read({ text: 'source:action' }))).toEqual(['Ran tests']);
    expect((await read({ text: 'flow' })).levels).toEqual({ error: 1, warn: 1, info: 0, debug: 0 });
  });

  it('sources to leave out: still named, so they can be shown again', async () => {
    const page = await read({ hidden: ['app-events', 'action:*'] });
    expect(messages(page)).toEqual(['Flow failed', 'Slow flow', 'Started']);
    expect(page.sources).toEqual([
      { name: 'flows', lines: 2 },
      { name: 'action:Run tests', lines: 1 },
      { name: 'app-events', lines: 1 },
      { name: 'host/packs', lines: 1 },
    ]);
    // A star is the only sign that stands for something else
    expect(messages(await read({ hidden: ['host.packs', 'brai', 'a|b'] }))).toHaveLength(5);
  });

  it('what came after a moment, so that a page can be cleared', async () => {
    const [newest] = (await read()).lines;
    expect(await read({ after: newest!.at })).toMatchObject({ lines: [], total: 0 });
    const opened = open({ after: newest!.at });
    await opened.read();
    log('After that');
    expect(messages(await opened.read())).toEqual(['After that']);
  });
});

describe('how much a page carries', () => {
  it('is the lines it asked for, however many follow', async () => {
    const opened = open({ limit: 3 });
    await opened.read();
    for (let index = 1; index <= 50; index++) {
      log(`line ${index}`);
      await opened.read();
    }
    log('the last');

    const page = await opened.read();

    expect(messages(page)).toEqual(['the last', 'line 50', 'line 49']);
    expect(page).toMatchObject({ matching: 51, total: 51, levels: { info: 51 } });
  });

  it('is a part of a line that is very long, which says how long it is', async () => {
    log('x'.repeat(50_000), { stack: 'y'.repeat(50_000), meta: { text: 'z'.repeat(50_000) } });

    const [shown] = (await read()).lines;

    expect(shown!.message).toHaveLength(4_001);
    expect(shown!.stack).toHaveLength(16_001);
    expect(shown!.data).toHaveLength(16_001);
    expect(shown!.size).toBeGreaterThan(150_000);
  });

  it('is never more than can be sent, whatever was asked for', async () => {
    const stack = 's'.repeat(16_000);
    fs.writeFileSync(file, Array.from({ length: 1_000 }, (_, index) => line(`line ${index}`, { stack })).join(''));

    const page = await read({ limit: 1_000 });

    expect(JSON.stringify(page).length).toBeLessThan(9_000_000);
    expect(page.lines.length).toBeGreaterThan(400);
    expect(page.lines[0]!.message).toBe('line 999');
    expect(page.matching).toBe(1_000);
  });
});

describe('following a log', () => {
  it('shows it at once, then after every change, until it is left', async () => {
    log('one');
    const shown: LogPage[] = [];
    const stop = followLog(file, { limit: 10 }, { show: (page) => shown.push(page), fail: (error) => expect.fail(String(error)) });
    await settles(() => expect(messages(shown.at(-1))).toEqual(['one']));
    log('two');
    await settles(() => expect(messages(shown.at(-1))).toEqual(['two', 'one']));
    stop();
    expect(shown).toHaveLength(2);
  });

  it('says that the file cannot be read, and shows it once it can', async () => {
    fs.mkdirSync(file);
    const said: string[] = [];
    const stop = followLog(file, { limit: 10 }, { show: (page) => said.push(...messages(page)!), fail: () => said.push('failed') });
    await settles(() => expect(said).toContain('failed'));
    fs.rmdirSync(file);
    log('one');
    await settles(() => expect(said.at(-1)).toBe('one'));
    stop();
  });
});
