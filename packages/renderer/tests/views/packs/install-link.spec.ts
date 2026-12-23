// A link that asks for a pack puts its question to the user wherever they are in the app, over the Packs surface's own
// machine: during onboarding too, when that surface is not drawn
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { state, system } from '@apackdev/state';
import { HOST, packsMachine, provideHostState } from '@apackdev/host/fe';
import { fakePrompts, startFeTestRuntime, stopFeTestRuntime, type FakePrompts } from '@apackdev/sdk/testing/fe';
import InstallLink from '@/views/packs/InstallLink.vue';

/** The shell as far as this reads it: where it is, moved from place to place as the user gets on */
const shellState = state<
  {
    data: { activeSurfaceId: string; pendingSurfaceId: string | null };
    states: { onboarding: { states: { letter: object; wizard: object } }; running: { states: { connecting: object; connected: object } } };
  },
  | { type: 'AT'; place: 'onboarding.letter' | 'onboarding.wizard' | 'running.connected' }
  | { type: 'SHOW'; surface: string; pending?: string }
>()({
  data: { activeSurfaceId: HOST.packs, pendingSurfaceId: null },
  initial: 'running',
  states: {
    onboarding: { initial: 'letter', states: { letter: {}, wizard: {} } },
    running: { initial: 'connecting', states: { connecting: {}, connected: {} } },
  },
  on: {
    AT: ({ place }) => ({ at: place }),
    SHOW: ({ surface, pending = null }) => ({ data: { activeSurfaceId: surface, pendingSurfaceId: pending } }),
  },
});

const request = { packSlug: 'acme/memos', sourceKind: 'github' as const };
let app: App;
let sys: ReturnType<typeof system>;
let prompts: FakePrompts;
/** What the Packs surface asked the backend for, which answers nothing here */
let asked: unknown[];
const send = async (event: Record<string, unknown>) => {
  sys.send({ ref: HOST.packs } as never, event as never);
  await nextTick();
};
const at = async (place: string) => {
  sys.send({ ref: HOST.application } as never, { type: 'AT', place } as never);
  await nextTick();
};
const show = async (surface: string, pending?: string) => {
  sys.send({ ref: HOST.application } as never, { type: 'SHOW', surface, pending } as never);
  await nextTick();
};
const packs = () => (sys.read({ ref: HOST.packs }) as { data: Record<string, unknown> }).data;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const press = async (label: string) => {
  [...dialog()!.querySelectorAll('button')].find((button) => button.textContent?.trim() === label)!.click();
  await nextTick();
};

beforeEach(() => {
  prompts = fakePrompts();
  startFeTestRuntime({ prompts });
  sys = system({ side: 'window' });
  asked = [];
  sys.attach({
    tell: () => {},
    ask: (_to, name, args) => {
      asked.push([name, args]);
      return () => {};
    },
    follow: () => ({ stop: () => {} }),
  });
  sys.start(HOST.application, shellState);
  sys.start(HOST.packs, packsMachine);
  app = createApp(InstallLink);
  provideHostState(app, sys);
  app.mount(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  app.unmount();
  sys.stop();
  document.body.replaceChildren();
  stopFeTestRuntime();
});

describe('what a link asks for', () => {
  it.each(['running.connected', 'onboarding.wizard'])('is asked at %s, and answered there', async (place) => {
    await at(place);
    await send({ type: 'UI.REVIEW_INSTALL', request });
    expect(dialog()!.textContent).toContain('Install memos?');

    await press('Install');

    expect(dialog()).toBeNull();
    expect(asked).toEqual([['INSTALL_PACK', request]]);
    expect(packs().installing).toBe('acme/memos');
  });

  it('waits for the connection and then for the welcome letter to be closed, which are drawn over it', async () => {
    await send({ type: 'UI.REVIEW_INSTALL', request });
    expect(dialog()).toBeNull();
    await at('onboarding.letter');
    expect(dialog()).toBeNull();

    await at('onboarding.wizard');

    expect(dialog()!.textContent).toContain('Install memos?');
  });
});

describe('what went wrong', () => {
  const refused = { type: 'UI.INSTALL_LINK_REFUSED', problem: 'it names no pack' };

  it('is said over onboarding, each time', async () => {
    await send(refused);
    await at('onboarding.letter');
    expect(prompts.notices).toEqual([]);

    await at('onboarding.wizard');
    expect(prompts.notices).toEqual([
      { kind: 'error', title: "Couldn't install the pack", text: expect.stringContaining('it names no pack') },
    ]);

    await send(refused);
    expect(prompts.notices).toHaveLength(2);
  });

  it('is left to the Packs surface where that is drawn', async () => {
    await at('running.connected');
    await send(refused);

    expect(prompts.notices).toEqual([]);
    expect(packs().error).toContain('it names no pack');

    // Read there already, it isn't said again elsewhere
    await show('default-setup/threads');
    expect(prompts.notices).toEqual([]);
  });

  it('is said where the surface the user last had open is drawn instead of the Packs one', async () => {
    await send(refused);
    await show('default-setup/threads');
    expect(prompts.notices, 'the page before there is a connection is drawn over it').toEqual([]);
    await at('running.connected');
    expect(prompts.notices).toEqual([
      { kind: 'error', title: "Couldn't install the pack", text: expect.stringContaining('it names no pack') },
    ]);
    expect(packs().error).toBeNull();
  });

  it('is said though the Packs surface shows until the one the user last had open is loaded', async () => {
    await show(HOST.packs, 'default-setup/threads');
    await at('running.connected');
    await send(refused);
    expect(prompts.notices).toHaveLength(1);
  });
});
