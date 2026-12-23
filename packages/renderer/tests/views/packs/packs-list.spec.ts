// The list of installed packs, over the Packs surface's own machine: a row opens its pack wherever it is clicked, its
// name is the button that does the same from the keyboard, and what else the row holds does only its own job
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { system } from '@apackdev/state';
import { HOST, packsMachine, provideHostState, type InstalledPackSummary } from '@apackdev/host/fe';
import Packs from '@/views/packs/canvas.vue';

const memos: InstalledPackSummary = {
  id: 'memo-pack',
  name: 'Memos',
  version: '1.0.0',
  updatesWith: 'user',
  enabled: true,
  entities: {},
  relKinds: {},
  roles: {},
  features: [],
  services: [],
  steps: [],
  artifacts: [],
  blocks: [],
  systems: [],
  entityCount: 0,
  hasFrontend: false,
  permissions: [],
  lifecycleHooks: [],
  migrationCount: 0,
  contentOffers: [],
  contentKept: [],
  dependencyProblems: [],
};

let app: App;
let sys: ReturnType<typeof system>;
let packs: ReturnType<typeof start>;
const start = () => sys.start(HOST.packs, packsMachine);
const selected = () => sys.read(packs).data.selectedPackId;
const named = (name: string) => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === name)!;

beforeEach(async () => {
  sys = system({ side: 'window' });
  let show!: (update: unknown) => void;
  sys.attach({
    tell: () => {},
    ask: () => () => {},
    follow(_feature, _view, _args, updated) {
      show = updated;
      return { stop: () => {} };
    },
  });
  packs = start();
  show({ ok: true, value: { packs: [memos], appPackSources: [], appPackSourceProblems: [] } });
  app = createApp(Packs);
  provideHostState(app, sys);
  app.mount(document.body.appendChild(document.createElement('div')));
  await nextTick();
});
afterEach(() => {
  app.unmount();
  sys.stop();
  document.body.replaceChildren();
});

it('opens a pack by pressing its name, or by a click anywhere on its row', async () => {
  named('Memos').click();
  expect(selected()).toBe('memo-pack');

  sys.send(packs, { type: 'UI.BACK' });
  await nextTick();
  named('Memos').parentElement!.click();
  expect(selected()).toBe('memo-pack');
});

it('does not open the pack its switch turns off', () => {
  document.querySelector<HTMLButtonElement>('[title="Disable"]')!.click();
  expect(selected()).toBeNull();
});
