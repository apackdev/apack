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
      broadcast('host/application', { type: 'ONBOARDING_COMPLETE' });
      broadcast('host/application', { type: 'SURFACE_VISIBILITY_UPDATED', surfaceVisibility: { 'default-setup/pages': false } });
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
      // System to system, as a backend system sends another: the same typed send
      tell('brain', { type: 'TRIGGER_BRAIN_EVENT', eventType: 'thread.fork' });
      // A role reaches whichever system plays it
      tell({ role: 'brain' }, { type: 'TRIGGER_BRAIN_EVENT', eventType: 'thread.fork' });
      // The host's systems, by ref
      tell('host/bus', { type: 'PACK_CHANGED', packId: 'default-setup' });
    }).toBeFunction();
  });

  it('rejects an unknown system, an unknown event type, a missing field, an ask and a union system or type', () => {
    expectTypeOf((systemId: 'threads' | 'terminal', brainIsDead: boolean) => {
      // @ts-expect-error not a system of this pack or its dependencies
      tell('unknown-system', { type: 'VIEW_THREAD', threadId: 'Thread-1' });
      // @ts-expect-error the brain doesn't receive what threads does, so a system can't send it one
      tell('brain', { type: 'VIEW_THREAD', threadId: 'Thread-1' });
      // @ts-expect-error VIEW_THREAD needs an id
      tell('threads', { type: 'VIEW_THREAD' });
      // @ts-expect-error what a feature answers is asked of it: `ask('pages', 'trash', …)`
      tell('pages', { type: 'trash', ids: ['Document-1'] });
      // @ts-expect-error one system per send
      tell(systemId, { type: 'VIEW_THREAD', threadId: 'Thread-1' });
      // @ts-expect-error one event type per send
      tell('brain', { type: brainIsDead ? 'START_BRAIN' : 'RESTART_BRAIN' });
      // @ts-expect-error the bus receives only PACK_CHANGED from pack code
      tell('host/bus', { type: 'CLIENT_CONNECTED' });
    }).toBeFunction();
  });
});

describe('ask', () => {
  // Wrapped in functions that never run: only their types are checked
  it("takes a system's ask or a feature's command by name, and answers what it declares", () => {
    expectTypeOf(async () => {
      const made = await ask('pages', 'add', { page: { title: 'New' } });
      if (made.ok) expectTypeOf(made.value).toEqualTypeOf<IdOf<'Document'>>();
      await ask('threads', 'GET_CHAT_START');
      const sent = await ask('agents', 'send', { text: 'Hi' });
      if (sent.ok) expectTypeOf(sent.value.started).toEqualTypeOf<boolean>();
    }).toBeFunction();
  });

  it('rejects an unknown feature, a name it does not answer and wrong arguments', () => {
    expectTypeOf(async () => {
      // @ts-expect-error not a feature of this pack or its dependencies
      await ask('unknown-feature', 'add', { page: { title: 'New' } });
      // @ts-expect-error another feature answers this one
      await ask('pages', 'GET_CHAT_START');
      // @ts-expect-error the threads system is told of a visit, and answers nothing
      await ask('threads', 'VIEW_THREAD', { threadId: 'Thread-1' });
      // @ts-expect-error trash needs the pages
      await ask('pages', 'trash', {});
      // @ts-expect-error and its arguments can't be left out
      await ask('pages', 'trash');
      // @ts-expect-error what the app does with packs is its windows' to ask
      await ask('host/packs', 'uninstall', { packId: 'other' });
    }).toBeFunction();
  });
});

describe('services.emitter in actions', () => {
  // Wrapped in functions that never run: only their types are checked
  it('accepts an event the surface or system receives', () => {
    expectTypeOf(() => {
      services.emitter.broadcast('default-setup/threads', { type: 'SHOW_THREAD', threadId: 't1' as IdOf });
      services.emitter.tell('default-setup/threads', { type: 'VIEW_THREAD', threadId: 'Thread-1' });
      services.emitter.tell({ role: 'brain' }, { type: 'TRIGGER_BRAIN_EVENT', eventType: 'user.message' });
    }).toBeFunction();
  });

  it('rejects an event the surface or system does not receive', () => {
    expectTypeOf(() => {
      // @ts-expect-error the flows surface doesn't receive this event
      services.emitter.broadcast('default-setup/flows', { type: 'SHOW_THREAD', threadId: 't1' as IdOf });
      // @ts-expect-error unknown surface
      services.emitter.broadcast('unknown-surface', { type: 'ANYTHING' });
      // @ts-expect-error actions name every pack surface <pack>/<feature>, this pack's own too
      services.emitter.broadcast('threads', { type: 'SHOW_THREAD', threadId: 't1' as IdOf });
      // @ts-expect-error VIEW_THREAD needs an id
      services.emitter.tell('default-setup/threads', { type: 'VIEW_THREAD' });
      // @ts-expect-error actions name every system <pack>/<feature>
      services.emitter.tell('threads', { type: 'VIEW_THREAD', threadId: 'Thread-1' });
    }).toBeFunction();
  });
});

describe('openSurface', () => {
  // Wrapped in functions that never run: only their types are checked
  it("takes this pack's surfaces by feature id, and nothing it can't name", () => {
    expectTypeOf(() => {
      openSurface('pages');
      openSettings('projects');
      openSettings({ kind: 'feature', featureRef: 'default-setup/pages' });
      // @ts-expect-error the app has no such page
      openSettings('project');
      // @ts-expect-error a misspelled ref names no surface
      openSurface('default-setp/pages');
      // @ts-expect-error nor does a misspelled feature id
      openSurface('pagse');
      // @ts-expect-error a surface named by data opens through untypedOpenSurface, which checks it at run time
      openSurface('whatever.anything');
    }).toBeFunction();
  });
});
