// A terminal somewhere else: a broker reached through a command, behind a socket of this app's.
//
// The far side here is a second broker on this machine, reached through the broker's own `proxy`, which is everything that
// `ssh host apack-terminal proxy` is except the transport. What is the app's, and shown here, is the socket it puts in front
// of that command: a session is opened and typed at through it, a window draws the session from it, and a command that
// reaches nothing says why.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TerminalClient, type ByteStream, type FrameUpdate } from '@apackdev/terminal-view';
import { sessionNumber } from '@apackdev/sdk/fe';
import { settles } from '@apackdev/sdk/testing/waiting';
import { connectTerminalView, findBrokerBinary } from '../../src/services/terminal.ts';
import { afterwards, holder, ownDataFolder, running, RUNS_SHELLS, service, title } from '../_support/terminal-service.ts';

const BINARY = findBrokerBinary() ?? '';

const folder = ownDataFolder();
let places = 0;

/** A place with a broker of its own, as the command that reaches it, and a file beside it */
function place() {
  const directory = path.join(folder, `far-${(places += 1)}`);
  fs.mkdirSync(directory, { mode: 0o700 });
  return { target: { command: [BINARY, 'proxy', '--socket', path.join(directory, 'far.sock')] }, file: path.join(directory, 'up') };
}

/** A command that says `words` as it fails to reach anything */
const unreachable = (words: string) => ({ command: ['/bin/sh', '-c', `echo "${words}" >&2; exit 255`] });

/** The end of a window's connection that its page has */
async function window(target: string): Promise<ByteStream> {
  const heard = new Set<(bytes: Uint8Array) => void>();
  const told = new Set<() => void>();
  const joined = await connectTerminalView(target, {
    bytes: (bytes) => heard.forEach((listener) => listener(bytes)),
    closed: () => told.forEach((listener) => listener()),
  });
  afterwards(() => joined.close());
  const on = <T>(listeners: Set<T>, listener: T) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    write: (bytes) => joined.send(bytes, () => {}),
    onData: (listener) => on(heard, listener),
    onClose: (listener) => on(told, listener),
    close: () => joined.close(),
  };
}

describe.skipIf(!RUNS_SHELLS)('a terminal on a target', () => {
  it('is a shell on the broker the command reaches, typed at like any other', async () => {
    const terminals = service({ theme: () => 'light' });
    const { target } = place();
    const far = holder();
    const session = await terminals.at(target).open(running(`read typed; ${title('$typed, on $COLORFGBG')}; read rest`), far.listeners);

    expect(session.target, 'a window has nothing to draw it from').toMatch(/^[0-9a-f]{12}$/);
    await session.write('from here\n');
    // In the colors of this app's window, which is what draws it
    await far.isTitled('from here, on 0;15');

    // And it is not the app's own broker, which has sessions of its own
    const local = await terminals.open(running('read rest'), holder().listeners);
    expect(local.target).toBeNull();
    expect(
      (await terminals.sessions()).map(({ pid }) => pid),
      'the far session is listed on this machine',
    ).toEqual([local.pid]);
    expect(
      (await terminals.at({ command: [...target.command] }).sessions()).map(({ pid }) => pid),
      'the same command is the same target',
    ).toEqual([session.pid]);
  });

  it('is drawn by a window from the socket in front of the same command', async () => {
    const session = await service().at(place().target).open(running('echo over there; read rest'), holder().listeners);

    const client = await TerminalClient.connect(await window(session.target!));
    const source = await client.attachSession(sessionNumber(session.id));
    const frames: FrameUpdate[] = [];
    source.subscribe({ onFrame: (frame) => void frames.push(frame), onSearchMatches() {}, onSearchDelta() {} });

    await settles(() => expect(frames.flatMap(({ rows }) => rows.map(({ text }) => text.trimEnd()))).toContain('over there'));
  });

  it('says why when the command reaches nothing', async () => {
    const target = unreachable('ssh: connect to host devbox port 22: No route to host');
    await expect(service().at(target).open(running('read rest'), holder().listeners)).rejects.toThrow(/No route to host/);
  });

  it('says what a command that hangs was doing when it was given up on', async () => {
    // The bound is the subject, so it is reached rather than waited out, but it must outlast the shell writing its first
    // line, which half a second did not on a busy machine: the refusal then had nothing to quote
    const terminals = service({ startMs: 3_000 });
    // A command that starts, complains, and never answers: a host that takes no connection
    const hangs = { command: ['/bin/sh', '-c', 'echo "waiting for the daemon" >&2; exec sleep 600'] };

    await expect(terminals.at(hangs).open(running('read rest'), holder().listeners)).rejects.toThrow(
      /\/bin\/sh ran for \d+\.\d s without answering: waiting for the daemon/,
    );
  });

  it('is given up on when the app leaves it before its command has answered', async () => {
    // Longer to answer in than a test may do nothing for, so a stop that waited for the answer fails here
    const terminals = service({ startMs: 600_000 });
    const hangs = { command: ['/bin/sh', '-c', 'exec sleep 600'] };
    const opening = expect(terminals.at(hangs).open(running('read rest'), holder().listeners)).rejects.toThrow(
      /Couldn't reach the terminal target/,
    );

    await terminals.shutdown();
    await opening;
  });

  it('is reached once it is there, however often its command reached nothing before', async () => {
    const terminals = service();
    // A command that reaches nothing until a file says the far side is up: a network that came back
    const { target, file: up } = place();
    const reaches = {
      command: ['/bin/sh', '-c', `[ -f "$0" ] || { echo "not there yet" >&2; exit 255; }; exec "$@"`, up, ...target.command],
    };

    // More often than a broker of this machine's is given to start, which is a binary that stays broken
    for (let tried = 0; tried < 5; tried += 1) {
      await expect(terminals.at(reaches).open(running('read rest'), holder().listeners)).rejects.toThrow(/not there yet/);
    }
    fs.writeFileSync(up, '');

    expect((await terminals.at(reaches).open(running('read rest'), holder().listeners)).target).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('where a window is pointed to draw a terminal', () => {
  it('is only ever a socket this app made for a target', async () => {
    await expect(window('../../../etc/passwd')).rejects.toThrow(/names no terminal target/);
    await expect(window('/tmp/some.sock')).rejects.toThrow(/names no terminal target/);
    await expect(window('0123456789ab')).rejects.toThrow(/No terminal broker answers at .*r-0123456789ab/);
  });
});
