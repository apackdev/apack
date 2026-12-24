// The root event bus: what is emitted on it is heard by whoever listens as it is emitted
import type { Port } from '@apackdev/state';
import { afterEach, expect, it, vi } from 'vitest';
import { createRootEvents } from '../../src/runtime/root-events.ts';

afterEach(() => vi.restoreAllMocks());

const message = { to: 'memo-pack/memos', event: { type: 'ADD_MEMO' } };

it('gives a message and its connection to each listener, until that one stops', () => {
  const events = createRootEvents();
  const heard: unknown[] = [];
  const stop = events.onSystemSend((...given) => heard.push(['first', ...given]));
  events.onSystemSend((...given) => heard.push(['second', ...given]));
  events.emitSystemSend(message, 'window-1');
  stop();
  events.emitSystemSend(message);
  events.emitSurfaceSend(message);
  expect(heard).toEqual([
    ['first', message, 'window-1'],
    ['second', message, 'window-1'],
    ['second', message],
  ]);
});

it('tells whoever sent a message what handling it threw', () => {
  const events = createRootEvents();
  events.onSystemSend(() => {
    throw new Error('boom');
  });
  expect(() => events.emitSystemSend(message)).toThrow('boom');
});

// Each listener has something of its own to release on it, so one that throws must not keep another's state alive
it('tells every listener that a connection ended, whatever one of them throws', () => {
  const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
  const events = createRootEvents();
  const heard: string[] = [];
  events.onConnectionEnded((client) => {
    heard.push(`first:${client}`);
    throw new Error('boom');
  });
  events.onConnectionEnded((client) => heard.push(`second:${client}`));
  events.emitConnectionEnded('window-1');
  expect(heard).toEqual(['first:window-1', 'second:window-1']);
  expect(reported).toHaveBeenCalledOnce();
});

it('asks the bus that said last that it answers, and without one says that nothing is there', () => {
  const events = createRootEvents();
  const answering =
    (value: string): Port['ask'] =>
    (_to, _name, _args, _progress, done) => {
      done({ ok: true, value });
      return () => {};
    };
  const ask = () => {
    const done = vi.fn();
    events.ask('memo-pack/memos', 'count', {}, () => {}, done);
    return done.mock.calls;
  };
  const stopFirst = events.onAsk(answering('first'));
  const stopSecond = events.onAsk(answering('second'));
  expect(ask()).toEqual([[{ ok: true, value: 'second' }]]);
  stopSecond();
  expect(ask()).toEqual([[{ ok: true, value: 'first' }]]);
  stopFirst();
  expect(ask()).toEqual([
    [{ ok: false, failure: { kind: 'unavailable', message: `"memo-pack/memos" isn't running, so it can't answer "count"` } }],
  ]);
});
