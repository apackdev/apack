// The palette in a window, over its real shell: opened by its keys wherever the focus is, and leaving the focus where a
// choice leads. What the focus decides of any other key press is here too, since that takes a document.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, getCurrentInstance, h, nextTick, shallowRef, type VNodeChild } from 'vue';
import { state } from '@apackdev/state';
import type { AttentionItem, PaletteEntry, SearchArgs, SearchHit } from '@apackdev/sdk/define';
import type { FeatureRef } from '@apackdev/sdk/ids';
import { fakeSettings, nativeFrontendDeclarationFixture } from '@apackdev/sdk/testing';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import {
  createFePackRegistry,
  createShell,
  createWindowPackCatalog,
  provideHostState,
  type AskSource,
  type ShellConnection,
  type ShellRuntime,
} from '@apackdev/host/fe';
import Dialog from '@apackdev/ui/design/Dialog';
import ImageLightbox from '@apackdev/ui/design/ImageLightbox';
import { closeOnItsKey } from '@/boot/close-key';
import WindowPalette from '@/views/palette/WindowPalette.vue';

const ask = vi.hoisted(() => vi.fn<AskSource>());
vi.mock('@/runtime/search', () => ({ askFeature: ask }));
const searchSettings = vi.hoisted(() => vi.fn<(args: SearchArgs) => SearchHit[]>());
vi.mock('@/views/settings/search', () => ({ searchSettings }));
vi.mock('@/views/layout/surface-navigation', async () => {
  const { shallowRef } = await import('vue');
  return { useSurfaceNavigation: () => shallowRef([]) };
});

/** What the surfaces were sent, each with the surface */
let heard: [event: string, surface: string][];
/** What a surface does with what it is sent, beside noting it */
let act: (event: string) => void;
let shell: ShellRuntime;
/** What a shortcut that was pressed over a page of the browser comes in by */
let pressedInPage: (shortcut: 'cmd+k') => void;
const giveBack = vi.fn();
/** Lists what needs the person in the chat */
let listed: (items: AttentionItem[]) => void;
/** What lies over the surfaces, when a case has something there */
const over = shallowRef<() => VNodeChild>(() => null);

type Heard = { type: 'NEW' | 'FIND' | 'LEFT' | 'CLOSE' | 'SHOW' | 'STOP' } | { type: 'OPEN_TAB'; tab?: string };

function surface(ref: string, label: string) {
  const hear = ({ type }: { type: string }) => {
    heard.push([type, ref]);
    act(type);
  };
  const machine = state<{ data: { tab: string | undefined } }, Heard>()({
    data: { tab: undefined },
    on: { NEW: hear, FIND: hear, LEFT: hear, CLOSE: hear, SHOW: hear, STOP: hear, OPEN_TAB: ({ tab }) => ({ data: { tab } }) },
  });
  return { surface: { label, icon: {}, state: machine, canvas: {} } };
}

const FIND: PaletteEntry = { id: 'find', title: 'Find', shortcut: 'cmd+f', event: { type: 'FIND' } };
const BOARD: PaletteEntry[] = [
  { id: 'new', title: 'New card', shortcut: 'cmd+n', event: { type: 'NEW' } },
  // Which a text takes for its own: it goes to the start of the line
  { id: 'left', title: 'The card on the left', shortcut: 'cmd+left', event: { type: 'LEFT' } },
  { id: 'close', title: 'Close the card', shortcut: 'cmd+w', when: 'tab', event: { type: 'CLOSE' } },
  FIND,
];
const CHAT: PaletteEntry[] = [FIND, { id: 'stop', title: 'Stop the reply', shortcut: 'cmd+j', everywhere: true, event: { type: 'STOP' } }];

const registration = {
  id: 'mine',
  features: { board: { ...surface('mine/board', 'Board'), default: true as const }, chat: surface('mine/chat', 'Chat') },
};

const host = { id: 'host', features: { settings: surface('host/settings', 'Settings') } };

/** The parts of two surfaces, the board being open, with the palette beside them */
const Frame = defineComponent({
  setup() {
    provideHostState(getCurrentInstance()!.appContext.app, shell.system);
    const part = (area: string, owner: string, inside: VNodeChild) =>
      h('div', { 'data-contribution-area': area, 'data-contribution-owner': owner }, [inside]);
    return () => [
      part('canvas', 'mine/board', [
        h('input', { 'aria-label': 'Title' }),
        h('button', 'Card'),
        h('input', { 'type': 'checkbox', 'aria-label': 'Done' }),
      ]),
      part('chat', 'mine/chat', h('textarea', { 'aria-label': 'Message' })),
      over.value(),
      h(WindowPalette),
    ];
  },
});

const unfollowed = () => () => {};

beforeEach(async () => {
  vi.stubGlobal('navigator', { platform: 'MacIntel' });
  [heard, act, over.value] = [[], () => {}, () => null];
  ask.mockReset().mockResolvedValue({ ok: true, value: [] });
  searchSettings.mockReset().mockReturnValue([]);
  giveBack.mockReset();

  const packs = createFePackRegistry();
  const declarations = [registration, host].map((pack) => {
    const declaration = nativeFrontendDeclarationFixture(pack);
    packs.registerPackFE({ kind: 'native', declaration }, pack);
    return declaration;
  });
  const offer = (feature: string, label: string, palette: PaletteEntry[]) => ({
    ref: `mine/${feature}` as FeatureRef,
    label,
    palette,
    isSearched: feature === 'board',
    hasAttention: feature === 'chat',
  });
  let connection!: ShellConnection;
  shell = createShell({
    packs,
    catalog: {
      ...createWindowPackCatalog({ catalog: unfollowed, dslDefinitions: unfollowed }, declarations),
      offers: () => [offer('board', 'Board', BOARD), offer('chat', 'Chat', CHAT)],
    },
    client: {
      tell() {},
      ask: () => () => {},
      subscribe(next) {
        connection = next;
        return () => {};
      },
      watchView({ view }, hear) {
        if (view === 'attention') listed = (value) => hear({ ok: true, value, commit: 0 });
        return () => {};
      },
      packClientReady: () => Promise.resolve(),
      entityExists: () => Promise.resolve(true),
      describeConnection: () => Promise.resolve(''),
    },
    settings: { port: fakeSettings(), onFeatureChanged: () => () => {} },
    packFrontends: { load: () => Promise.resolve(null), unload() {} },
    storage: { loadPanelSizes: () => undefined, savePanelSizes() {} },
    notify: { error() {}, errorPage() {}, clearErrorPage() {} },
    target: window,
    pageKeys: {
      setShortcuts() {},
      onPressed(pressed) {
        pressedInPage = (shortcut) => pressed(shortcut, false);
        return () => {};
      },
      giveBack,
    },
  }).start();
  connection.onConnected();
  const event = { type: 'CLIENT_CONNECTED', hasOnboarded: true, surfaceVisibility: {} };
  connection.onMessage({ to: 'host/application', event });
  await mount(Frame);
});
afterEach(() => {
  unmountAll();
  shell.stop();
  vi.unstubAllGlobals();
});

/** Presses a key with ⌘ on what has the focus, and lets what opens or closes do so; whether something took it */
async function command(key: string): Promise<boolean> {
  const isLeft = await press(key, { metaKey: true });
  await settle();
  return !isLeft;
}
const focus = (role: string, name: string) => byRole(role, name).focus();
const focused = () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent;
const isOpen = () => document.querySelector('[role="combobox"]') !== null;
async function type(text: string) {
  const field = byRole('combobox', 'Search everything') as HTMLInputElement;
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

it('opens over a text that is being written, and gives the focus back to it', async () => {
  focus('textbox', 'Message');
  expect(await command('k')).toBe(true);
  expect([isOpen(), focused()]).toEqual([true, 'Search everything']);
  await press('Escape');
  await settle();
  expect([isOpen(), focused()]).toEqual([false, 'Message']);
});

it('leaves the focus where what was found is shown, which is done once the palette is gone', async () => {
  const hit: SearchHit = { id: '1', title: 'Plan the week', open: { type: 'SHOW' } };
  ask.mockResolvedValue({ ok: true, value: [hit] });
  let wasOpen: boolean | undefined;
  act = () => {
    wasOpen = isOpen();
    focus('textbox', 'Title');
  };
  focus('textbox', 'Message');
  await command('k');
  await type('plan');
  await press('Enter');
  await settle();
  expect([heard, wasOpen, focused()]).toEqual([[['SHOW', 'mine/board']], false, 'Title']);
});

it('goes to what needs the person, which it lists before anything is typed', async () => {
  listed([{ id: 'a', reason: 'question', title: 'Which branch?', since: 0, open: { type: 'SHOW' } }]);
  await command('k');
  byRole('option', 'Which branch?, Has a question').click();
  await settle();
  expect([heard, isOpen()]).toEqual([[['SHOW', 'mine/chat']], false]);
});

it('finds in Settings too, which the window searches itself, and opens it there', async () => {
  searchSettings.mockReturnValue([{ id: 'packs', title: 'Installed packs', open: { type: 'SHOW' } }]);
  await command('k');
  await type('packs');
  expect(ask.mock.calls.map(([{ ref }]) => ref)).toEqual(['mine/board']);
  expect(searchSettings).toHaveBeenCalledExactlyOnceWith({ text: 'packs', limit: 6 });
  expect(byRole('group', 'Settings').querySelector('[role="option"]')!.textContent).toContain('Installed packs');
  await press('Enter');
  await settle();
  expect([heard, shell.read()!.data.activeSurfaceId]).toEqual([[['SHOW', 'host/settings']], 'host/settings']);
});

it('does what the keys of a command do while it is open, which it lists them with, and closes by its own', async () => {
  focus('button', 'Card');
  await command('k');
  await command('n');
  expect([heard, isOpen()]).toEqual([[['NEW', 'mine/board']], false]);
  await command('k');
  await command('k');
  expect([heard.length, isOpen(), focused()]).toEqual([1, false, 'Card']);
});

it('has the keyboard given back to the page of the browser it opened over once it is gone', async () => {
  pressedInPage('cmd+k');
  await settle();
  expect(isOpen()).toBe(true);
  giveBack.mockImplementation(() => expect(isOpen()).toBe(false));
  await press('Escape');
  await settle();
  expect(giveBack).toHaveBeenCalledOnce();
});

it('leaves a text the keys it is written with, and has the rest', async () => {
  focus('textbox', 'Title');
  expect([await command('ArrowLeft'), await command('n')]).toEqual([false, true]);
  focus('button', 'Card');
  expect(await command('ArrowLeft')).toBe(true);
  // An input in which nothing is written
  focus('checkbox', 'Done');
  expect(await command('ArrowLeft')).toBe(true);
  expect(heard).toEqual([
    ['NEW', 'mine/board'],
    ['LEFT', 'mine/board'],
    ['LEFT', 'mine/board'],
  ]);
});

it('runs the command of the surface that has the focus, though another is open', async () => {
  focus('textbox', 'Message');
  await command('f');
  focus('textbox', 'Title');
  await command('f');
  expect(heard).toEqual([
    ['FIND', 'mine/chat'],
    ['FIND', 'mine/board'],
  ]);
});

it.each<[string, () => VNodeChild]>([
  ['a dialog', () => h(Dialog, { open: true, title: 'Rename' }, () => h('button', 'Done'))],
  ['a picture', () => h(ImageLightbox, { modelValue: true, imageSrc: 'data:,' })],
])('waits with what is under %s, and has what works everywhere', async (_what, drawn) => {
  over.value = drawn;
  await settle();
  expect([await command('n'), await command('j')]).toEqual([false, true]);
  expect(heard).toEqual([['STOP', 'mine/chat']]);
  await command('k');
  expect(isOpen()).toBe(true);
});

it('leaves a popout the key that closes it for as long as no command here has a use for it', async () => {
  const close = vi.fn();
  vi.stubGlobal('electronAPI', { windowControls: { close } });
  closeOnItsKey();
  focus('button', 'Card');
  shell.sendToSurface('mine/board', { type: 'OPEN_TAB', tab: 'first' });
  await command('w');
  expect([heard, close.mock.calls.length]).toEqual([[['CLOSE', 'mine/board']], 0]);
  shell.sendToSurface('mine/board', { type: 'OPEN_TAB' });
  await command('w');
  await nextTick();
  expect([heard.length, close.mock.calls.length]).toEqual([1, 1]);
});
