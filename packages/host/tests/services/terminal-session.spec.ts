// A terminal session as whoever opened it holds it, over the broker the app runs.
import { mkdirSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TerminalEvent } from '@apackdev/sdk/services';
import { settles } from '@apackdev/sdk/testing/waiting';
import { holder, isAlive, ownDataFolder, running, RUNS_SHELLS, service, title } from '../_support/terminal-service.ts';

const folder = ownDataFolder();

describe.skipIf(!RUNS_SHELLS)('a session', () => {
  it('runs what it was asked to, where and with what it was told, in the terminal the app says it is', async () => {
    const cwd = path.join(folder, 'a project');
    mkdirSync(cwd);
    const held = holder();
    const program = running(`${title('$PWD|$GREETING|$TERM|$TERM_PROGRAM|$COLORTERM|$COLORFGBG')}; read rest`);

    const session = await service().open({ ...program, cwd, env: { GREETING: 'good morning' } }, held.listeners);

    await held.isTitled(`${cwd}|good morning|xterm-256color|apack|truecolor|15;0`);
    expect(session.pid && isAlive(session.pid)).toBe(true);
    expect(session.target, "it is said to be on another machine than the app's").toBeNull();
  });

  it('is typed at', async () => {
    const held = holder();
    const session = await service().open(running(`read typed; ${title('$typed')}; read rest`), held.listeners);
    await session.write('grüezi\n');
    await held.isTitled('grüezi');
  });

  it('says how it ended, by a status or by a signal', async () => {
    const terminals = service();
    const exits = holder();
    // Not before it was attached to, which it waits to be typed at for
    const leaves = await terminals.open(running('read go; exit 7'), exits.listeners);
    const ends = holder();
    const ended = await terminals.open(running('read go; kill -TERM $$'), ends.listeners);
    await leaves.write('\n');
    await ended.write('\n');

    expect(await exits.hasEnded()).toEqual({ code: 7, signal: null });
    expect(await ends.hasEnded()).toEqual({ code: null, signal: 'SIGTERM' });
    // What is asked of it after that is no fault of whoever asks: they hear of its end as it is told
    await leaves.write('too late');
    await leaves.terminate();
  });

  it('ends with everything it started when it is terminated', async () => {
    const held = holder();
    const session = await service().open(running(`nohup sleep 600 >/dev/null 2>&1 & ${title('$!')}; wait`), held.listeners);
    const started = Number(await held.hears((event) => event.kind === 'title' && event.title, 'The pid of what it started'));

    await session.terminate();

    expect(held.ends, 'answered while it was still running').toHaveLength(1);
    await settles(() => expect(isAlive(started), 'what it had started went on running').toBe(false));
  });

  /** What a shell says of a command is believed when the shell proves with the session's key that it is the one that says it */
  it('says how a command ended: as its status when the shell vouches for it, as a claim when anything could have', async () => {
    const marksKey = '00112233445566778899aabbccddeeff';
    // Not before it was attached to: the end of a command is told once, to whoever listens then
    const marks = `read go; printf '\\033]633;V;S;1;${marksKey};make\\007\\033]633;V;F;1;${marksKey};2;\\007\\033]133;C\\007\\033]133;D;0\\007'; read rest`;
    const terminals = service();
    const vouched = holder();
    const vouching = await terminals.open({ ...running(marks), marksKey }, vouched.listeners);
    const claimed = holder();
    const claiming = await terminals.open(running(marks), claimed.listeners);
    await vouching.write('\n');
    await claiming.write('\n');

    const outcome = (event: TerminalEvent) => event.kind === 'commandFinished' && event.record.outcome;
    expect(await vouched.hears(outcome, 'The end of the command')).toEqual({ kind: 'exited', code: 2 });
    expect(await claimed.hears(outcome, 'The end of the command')).toEqual({ kind: 'claimed', code: 0 });
  });

  it('is on the list of those that run, until it has ended', async () => {
    const terminals = service();
    const held = holder();
    const session = await terminals.open(running(`${title('at work')}; read rest`), held.listeners);
    await held.isTitled('at work');

    expect(await terminals.sessions()).toEqual([
      expect.objectContaining({ id: session.id, pid: session.pid, cols: 80, rows: 24, kept: false, title: 'at work' }),
    ]);

    await session.terminate();
    expect(await terminals.sessions()).toEqual([]);
  });
});

describe.skipIf(!RUNS_SHELLS)("what a session's programs say they are doing", () => {
  /** One report, as a program prints it */
  const says = (record: string) => `printf '\\033]7501;${record}\\033\\\\'`;
  const statusOf = (id: string) => (event: TerminalEvent) => event.kind === 'programStatus' && event.record.id === id && event.record;

  it('is told as each record changes and goes', async () => {
    const held = holder();
    const session = await service().open(
      running(`${says('state=working:progress=30')}; read go; ${says('state=clear')}; read rest`),
      held.listeners,
    );

    const working = await held.hears(statusOf(''), 'The record');
    expect(working).toMatchObject({ state: 'working', kind: null, progress: 30, app: null, title: null, message: null });
    expect(Math.abs(Date.now() - working.sinceMs), 'when it began, by the clock').toBeLessThan(60_000);

    await session.write('\n');
    await held.hears((event) => event.kind === 'programStatusCleared' && event.id === '', 'The record going');
  });

  it('is told once it is known whether the program it names is the one in front, and only then', async () => {
    const held = holder();
    // "Apply?", from the shell itself, and in the name of a program that isn't there
    await service().open(
      running(`${says('state=blocked:kind=permission:id=own:app=sh:msg=QXBwbHk/')}; ${says('state=done:id=other:app=codex')}; read rest`),
      held.listeners,
    );

    expect(await held.hears(statusOf('own'), 'The record of the shell')).toMatchObject({
      kind: 'permission',
      message: 'Apply?',
      confirmed: 'matched',
    });
    expect(await held.hears(statusOf('other'), 'The record of the other')).toMatchObject({ state: 'done', confirmed: 'mismatched' });
  });
});
