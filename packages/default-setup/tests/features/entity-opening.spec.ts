import { expect, it, vi } from 'vitest';
import { system, type AnyState, type State } from '@apackdev/state';
import { defectGuard } from '@apackdev/state/testing';
import type { OpenEntity } from '@apackdev/sdk/events';
import actions from '#features/actions/fe/state.ts';
import prompts from '#features/prompts/fe/state.ts';
import threads from '#features/threads/fe/state.ts';
import flows from '#features/flows/fe/state.ts';

vi.hoisted(() => {
  (globalThis as { addEventListener?: unknown }).addEventListener ??= () => {};
});
const tell = vi.hoisted(() => vi.fn());

interface DestinationActor {
  send(event: OpenEntity): void;
  pushView(view: string, value: unknown): void;
  getSnapshot(): { value: unknown; context: unknown };
  stop(): void;
}
function startStateSurface(ref: string, def: AnyState): DestinationActor {
  const follows: Array<{ view: string; updated: (value: unknown) => void; stopped: boolean }> = [];
  const guard = defectGuard();
  const sys = system({ side: 'window', onDefect: guard.onDefect });
  sys.attach({
    tell: (to, event) => {
      tell(to, event);
    },
    ask: () => () => {},
    follow: (_feature, view, _args, updated) => {
      const sub = { view, updated, stopped: false };
      follows.push(sub);
      return {
        stop: () => {
          sub.stopped = true;
        },
      };
    },
  });
  const handle = sys.start(ref, def as State<any, any, any, never>);
  return {
    send: (event) => sys.send(handle, event as never),
    pushView: (view, value) => {
      const sub = [...follows].reverse().find((f) => f.view === view && !f.stopped);
      if (!sub) throw new Error(`No active follow for view "${view}"`);
      sub.updated({ ok: true, value });
    },
    getSnapshot: () => {
      const snap = sys.read(handle) as { at?: string; data: unknown };
      return { value: snap.at, context: snap.data };
    },
    stop: () => {
      guard.assertNone();
      sys.stop();
      guard[Symbol.dispose]();
    },
  };
}
const destinations: Array<[string, () => DestinationActor]> = [
  ['actions', () => startStateSurface('default-setup/actions', actions)],
  ['prompts', () => startStateSurface('default-setup/prompts', prompts)],
  ['threads', () => startStateSurface('default-setup/threads', threads)],
  ['flows', () => startStateSurface('default-setup/flows', flows)],
];

it.each(destinations)('%s ignores an entity it does not declare as a destination', (_, start) => {
  const actor = start();
  try {
    const before = actor.getSnapshot();
    tell.mockClear();
    actor.send({ type: 'OPEN_ENTITY', id: 'Artifact-unrelated' });
    expect(actor.getSnapshot().value).toEqual(before.value);
    expect(actor.getSnapshot().context).toEqual(before.context);
    expect(tell).not.toHaveBeenCalled();
  } finally {
    actor.stop();
  }
});

it('opens a thread, and shows the one asked for last once it is read', () => {
  const actor = startStateSurface('default-setup/threads', threads);
  const read = (id: string, topic: string) => actor.pushView('threads', { threads: [{ id, topic }], total: 1 });
  try {
    actor.send({ type: 'OPEN_ENTITY', id: 'Thread-first' });
    expect(tell).toHaveBeenLastCalledWith('default-setup/threads', { type: 'VIEW_THREAD', threadId: 'Thread-first' });
    actor.send({ type: 'OPEN_ENTITY', id: 'Thread-second' });
    expect(actor.getSnapshot()).toMatchObject({ value: 'view', context: { viewedId: 'Thread-second', viewed: undefined } });
    read('Thread-second', 'Current');
    expect(actor.getSnapshot()).toMatchObject({ value: 'view', context: { viewed: { topic: 'Current' } } });
  } finally {
    actor.stop();
  }
});
