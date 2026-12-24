// services.emitter names systems and surfaces `<packId>/<featureId>`: an action is content, so a bare name would
// rebind on a copy into another pack. Both sends resolve against what the bound registry has registered, and a
// name nothing is registered under throws at the call, naming the form to write — rather than being dropped by
// the bus. `createActionEmitter` below is the same sends with a sender bound; what changes is who the message says
// sent it, never what a name means.
import * as os from 'node:os';
import { describe, expect, it } from 'vitest';
import { createActionEmitter } from '../../src/services/index.ts';
import { startTestRuntime, testRootEvents } from '../../src/testing/index.ts';
import { testPacks } from '../../src/testing/packs.ts';

process.env.APACK_ENV ??= 'test';
process.env.APACK_USER_DATA_DIR ??= os.tmpdir();
// No registry: the refs a test declares are what the sends resolve against
startTestRuntime();
for (const ref of ['default-setup/pages', 'ext/pages', 'host/packs']) testPacks.systems.add(ref);
for (const ref of ['default-setup/threads', 'host/application']) testPacks.surfaces.add(ref);

function sent(send: () => void): unknown[] {
  const received: unknown[] = [];
  const stops = [
    testRootEvents.onSystemSend((event) => received.push(event)),
    testRootEvents.onSurfaceSend((event) => received.push(event)),
  ];
  try {
    send();
  } finally {
    stops.forEach((stop) => stop());
  }
  return received;
}

describe('services.emitter', () => {
  it('sends to the system a <packId>/<featureId> name resolves to', () => {
    expect(
      sent(() => {
        createActionEmitter().tell('default-setup/pages', { type: 'GET_PAGES' });
        createActionEmitter().tell('ext/pages', { type: 'GET_PAGES' });
      }),
    ).toEqual([
      { to: 'default-setup/pages', event: { type: 'GET_PAGES' } },
      { to: 'ext/pages', event: { type: 'GET_PAGES' } },
    ]);
  });

  it("sends to the surface a <packId>/<featureId> name is, the host's included", () => {
    expect(
      sent(() => {
        createActionEmitter().broadcast('default-setup/threads', { type: 'SHOW_THREAD', threadId: 'Thread-1' });
        createActionEmitter().broadcast('host/application', { type: 'ONBOARDING_COMPLETE' });
      }),
    ).toEqual([
      { to: 'default-setup/threads', event: { type: 'SHOW_THREAD', threadId: 'Thread-1' } },
      { to: 'host/application', event: { type: 'ONBOARDING_COMPLETE' } },
    ]);
  });

  // The host is a pack: its surfaces are named like any other's
  it("throws for a host surface's bare id, naming its ref", () => {
    expect(() => createActionEmitter().broadcast('application', { type: 'ONBOARDING_COMPLETE' })).toThrow(
      'No registered surface is named "application": actions name a surface "<packId>/<featureId>" — did you mean "host/application"?',
    );
  });

  // The documented form before surfaces were addressed per pack: an action a user wrote then still says this
  it('throws for a bare feature name, naming the pack it most likely means, and sends nothing', () => {
    expect(
      sent(() => {
        expect(() => createActionEmitter().broadcast('threads', { type: 'SHOW_THREAD', threadId: 'Thread-1' })).toThrow(
          'No registered surface is named "threads": actions name a surface "<packId>/<featureId>" — did you mean "default-setup/threads"?',
        );
        expect(() => createActionEmitter().tell('pages', { type: 'GET_PAGES' })).toThrow(
          'No registered system is named "pages": actions name a system "<packId>/<featureId>"',
        );
      }),
    ).toEqual([]);
  });

  it('throws for a name no pack registered', () => {
    expect(() => createActionEmitter().broadcast('ext/threads', { type: 'X' })).toThrow('No registered surface is named "ext/threads"');
    expect(() => createActionEmitter().tell('other/pages', { type: 'X' })).toThrow('No registered system is named "other/pages"');
  });
});

// What a pack running user-authored code builds per run (default-setup's `runActionCode`). Who it says it is, is the
// whole difference: the names it takes are refs either way, because an action is content that can be copied to another
// pack, where a bare name would rebind (`facade-typing.spec.ts` in the CLI).
describe('createActionEmitter', () => {
  const emitter = createActionEmitter({ from: 'default-setup', via: 'action:Summarise Thread' });

  it('says which pack runs the action, and which action it is, on what it sends', () => {
    expect(
      sent(() => {
        emitter.broadcast('default-setup/threads', { type: 'SHOW_THREAD', threadId: 'Thread-1' });
        emitter.tell('ext/pages', { type: 'GET_PAGES' });
      }),
    ).toEqual([
      { to: 'default-setup/threads', event: { type: 'SHOW_THREAD', threadId: 'Thread-1' }, by: 'default-setup (action:Summarise Thread)' },
      { to: 'ext/pages', event: { type: 'GET_PAGES' }, by: 'default-setup (action:Summarise Thread)' },
    ]);
  });

  it('still refuses a bare feature name', () => {
    expect(
      sent(() => {
        expect(() => emitter.broadcast('threads', { type: 'SHOW_THREAD', threadId: 'Thread-1' })).toThrow(
          'No registered surface is named "threads"',
        );
      }),
    ).toEqual([]);
  });
});
