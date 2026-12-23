// Compile-time checks, run by `vue-tsc` (npm run typecheck:pack). Exact type equality and expected
// errors fail if the generated events regress to `any` or accept a wrong event.
import { openSettings } from '@apackdev/sdk/fe';
import { describe, expectTypeOf, it } from 'vitest';
import type { HostSurfaceEvents } from '@apackdev/sdk/events';
import type { IdOf } from '@apackdev/sdk/define';
import type { Services } from '../src/replaced/services.ts';
import type { SurfaceInboxOf } from '@apackdev/sdk/events';
import { ask, broadcast, tell } from '#generated/events.ts';
import { openSurface } from '#generated/fe.ts';
import type { PackNet } from '#generated/state.ts';
import type { OutgoingFlowsEvents } from '#features/flows/be/types.ts';
import type { OutgoingThreadsEvents } from '#features/threads/be/types.ts';
import type { Contract as ThreadsContract } from '#features/threads/fe/contract.ts';
import type { Contract as FlowsContract } from '#features/flows/fe/contract.ts';

// The inbox each surface's contract declares
type ThreadsAccepts = SurfaceInboxOf<ThreadsContract>;
type FlowsAccepts = SurfaceInboxOf<FlowsContract>;

// What a content action receives
declare const services: Services;

describe('what a surface is sent', () => {
  type SentTo<Surface extends keyof PackNet['surfaces']> = PackNet['surfaces'][Surface]['events'];

  it('maps each surface to exactly the events it receives', () => {
    // A surface receives its own feature's system's events, plus the inbox its `Contract` declares
    expectTypeOf<SentTo<'threads'>>().toEqualTypeOf<OutgoingThreadsEvents | ThreadsAccepts>();
    expectTypeOf<SentTo<'flows'>>().toEqualTypeOf<OutgoingFlowsEvents | FlowsAccepts>();
    expectTypeOf<SentTo<'host/application'>>().toEqualTypeOf<HostSurfaceEvents['host/application']>();
  });

  it('has no entry for a surface nothing sends to', () => {
    // @ts-expect-error not a surface of this pack, its dependencies or the host
    expectTypeOf<SentTo<'unknown-surface'>>().toBeNever();
  });
});

describe('broadcast', () => {
  // Wrapped in functions that never run: only their types are checked
  it('accepts an event the surface receives', () => {
    expectTypeOf(() => {
      broadcast('threads', { type: 'SHOW_THREAD', threadId: 't1' as IdOf });
      broadcast('flows', { type: 'FLOW.SELECT', flowId: 'Flow-1' as IdOf });
      broadcast('host/application', { type: 'COMMANDS_UPDATED', commands: [] });
      broadcast('host/application', { type: 'SURFACE_VISIBILITY_UPDATED', surfaceVisibility: { 'default-setup/notes': false } });
    }).toBeFunction();
  });

  it('rejects an event the surface does not receive', () => {
    expectTypeOf(() => {
      // @ts-expect-error the threads surface doesn't receive the flows surface's events
      broadcast('threads', { type: 'FLOW.SELECT', flowId: 'Flow-1' as IdOf });
      // @ts-expect-error not an application event
      broadcast('host/application', { type: 'SETTINGS_LOADED' });
      // @ts-expect-error unknown surface
      broadcast('unknown-surface', { type: 'ANYTHING' });
    }).toBeFunction();
  });
});

describe('tell', () => {
  // Wrapped in functions that never run: only their types are checked
  it('accepts an event the system receives', () => {
    expectTypeOf(() => {
      tell('notes', { type: 'VIEW_NOTE', id: 'Note-1' });
      // System to system, as a backend system sends another: the same typed send
      tell('brain', { type: 'TRIGGER_BRAIN_EVENT', eventType: 'thread.fork' });
      tell('threads', { type: 'VIEW_THREAD', threadId: 'Thread-1' });
      // A role reaches whichever system plays it
      tell({ role: 'brain' }, { type: 'TRIGGER_BRAIN_EVENT', eventType: 'thread.fork' });
      // The host's systems, by ref
      tell('host/bus', { type: 'PACK_CHANGED', packId: 'default-setup' });
    }).toBeFunction();
  });

  it('rejects an unknown system, an unknown event type, a missing field and a union system or type', () => {
    expectTypeOf((systemId: 'notes' | 'settings', brainIsDead: boolean) => {
      // @ts-expect-error not a system of this pack or its dependencies
      tell('unknown-system', { type: 'GET_SETTINGS' });
      // @ts-expect-error the settings system doesn't receive this event
      tell('settings', { type: 'VIEW_NOTE', id: 'Note-1' });
      // @ts-expect-error the brain doesn't receive what threads does, so a system can't send it one
      tell('brain', { type: 'VIEW_THREAD', threadId: 'Thread-1' });
      // @ts-expect-error VIEW_NOTE needs an id
      tell('notes', { type: 'VIEW_NOTE' });
      // @ts-expect-error what a system answers is asked of it
      tell('notes', { type: 'DELETE_NOTE', id: 'Note-1' });
      // @ts-expect-error one system per send
      tell(systemId, { type: 'GET_SETTINGS' });
      // @ts-expect-error one event type per send
      tell('brain', { type: brainIsDead ? 'START_BRAIN' : 'RESTART_BRAIN' });
      // @ts-expect-error the bus receives only PACK_CHANGED from pack code
      tell('host/bus', { type: 'CLIENT_CONNECTED' });
    }).toBeFunction();
  });
});

describe('ask', () => {
  // Wrapped in functions that never run: only their types are checked
  it('takes what a feature answers, by name, with its arguments', () => {
    expectTypeOf(() => {
      void ask('notes', 'DELETE_NOTE', { id: 'Note-1' });
      // @ts-expect-error DELETE_NOTE needs an id
      void ask('notes', 'DELETE_NOTE');
      // @ts-expect-error another feature answers this one
      void ask('notes', 'GET_CHAT_START');
      // @ts-expect-error an event is told, and answers nothing
      void ask('notes', 'VIEW_NOTE', { id: 'Note-1' });
    }).toBeFunction();
  });
});

describe('services.emitter in actions', () => {
  // Wrapped in functions that never run: only their types are checked
  it('accepts an event the surface or system receives', () => {
    expectTypeOf(() => {
      services.emitter.broadcast('default-setup/threads', { type: 'SHOW_THREAD', threadId: 't1' as IdOf });
      services.emitter.tell('default-setup/notes', { type: 'VIEW_NOTE', id: 'Note-1' });
      services.emitter.tell({ role: 'brain' }, { type: 'TRIGGER_BRAIN_EVENT', eventType: 'user.message' });
    }).toBeFunction();
  });

  it('rejects an event the surface or system does not receive', () => {
    expectTypeOf(() => {
      // @ts-expect-error the flows surface doesn't receive this event
      services.emitter.broadcast('default-setup/flows', { type: 'SET_PHASE', phase: 'Edit' });
      // @ts-expect-error unknown surface
      services.emitter.broadcast('unknown-surface', { type: 'ANYTHING' });
      // @ts-expect-error actions name every pack surface <pack>/<feature>, this pack's own too
      services.emitter.broadcast('threads', { type: 'SHOW_THREAD', threadId: 't1' as IdOf });
      // @ts-expect-error VIEW_NOTE needs an id
      services.emitter.tell('default-setup/notes', { type: 'VIEW_NOTE' });
      // @ts-expect-error actions name every system <pack>/<feature>
      services.emitter.tell('notes', { type: 'VIEW_NOTE', id: 'Note-1' });
    }).toBeFunction();
  });
});

describe('openSurface', () => {
  // Wrapped in functions that never run: only their types are checked
  it("takes this pack's surfaces by feature id, and nothing it can't name", () => {
    expectTypeOf(() => {
      openSurface('notes');
      openSettings('projects');
      openSettings({ kind: 'feature', featureRef: 'default-setup/notes' });
      // @ts-expect-error the app has no such page
      openSettings('project');
      // @ts-expect-error a misspelled ref names no surface
      openSurface('default-setp/notes');
      // @ts-expect-error nor does a misspelled feature id
      openSurface('noets');
      // @ts-expect-error a surface named by data opens through untypedOpenSurface, which checks it at run time
      openSurface('whatever.anything');
    }).toBeFunction();
  });
});
