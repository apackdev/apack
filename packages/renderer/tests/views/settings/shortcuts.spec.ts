// The page of shortcuts, over the commands of a real shell: what a change stores, that it works at once, what is said of two
// commands with the same keys, and how one is found.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PaletteEntry } from '@apackdev/sdk/define';
import type { FeatureRef } from '@apackdev/sdk/ids';
import { fakeSettings, nativeFrontendDeclarationFixture, type FakeSettings } from '@apackdev/sdk/testing';
import { byRole, fakePrompts, mount, press, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { createFePackRegistry, createShell, createWindowPackCatalog, type ShellRuntime } from '@apackdev/host/fe';
import { state } from '@apackdev/state';
import Shortcuts from '@/views/settings/pages/shortcuts/Shortcuts.vue';

const BOARD: PaletteEntry[] = [
  { id: 'new', title: 'New card', shortcut: 'cmd+n', event: { type: 'NEW' } },
  { id: 'find', title: 'Find a card', shortcut: 'cmd+shift+f', event: { type: 'FIND' } },
  { id: 'sort', title: 'Sort the cards', event: { type: 'SORT' } },
];
const CHAT: PaletteEntry[] = [{ id: 'stop', title: 'Stop the reply', shortcut: 'cmd+j', everywhere: true, event: { type: 'STOP' } }];

let settings: FakeSettings;
let shell: ShellRuntime;
let prompts: ReturnType<typeof fakePrompts>;
let agrees: boolean;
let stopHost: () => void;

beforeEach(async () => {
  vi.stubGlobal('navigator', { platform: 'MacIntel' });
  settings = fakeSettings({ app: { shortcuts: {} } });
  agrees = true;
  prompts = fakePrompts({ confirm: () => agrees });
  const packs = createFePackRegistry();
  const mine = {
    id: 'mine',
    features: { board: { surface: { label: 'Board', icon: {}, state: state()({}), canvas: {} }, default: true as const } },
  };
  const declaration = nativeFrontendDeclarationFixture(mine);
  packs.registerPackFE({ kind: 'native', declaration }, mine);
  const unfollowed = () => () => {};
  const offer = (feature: string, label: string, palette: PaletteEntry[]) => ({
    ref: `mine/${feature}` as FeatureRef,
    label,
    palette,
    isSearched: false,
    hasAttention: false,
  });
  shell = createShell({
    packs,
    catalog: {
      ...createWindowPackCatalog({ catalog: unfollowed, dslDefinitions: unfollowed }, [declaration]),
      offers: () => [offer('board', 'Board', BOARD), offer('chat', 'Chat', CHAT)],
    },
    client: {
      tell() {},
      ask: () => () => {},
      subscribe: unfollowed,
      watchView: unfollowed,
      packClientReady: () => Promise.resolve(),
      entityExists: () => Promise.resolve(true),
      describeConnection: () => Promise.resolve(''),
    },
    settings: { port: settings, onFeatureChanged: unfollowed },
    packFrontends: { load: () => Promise.resolve(null), unload() {} },
    storage: { loadPanelSizes: () => undefined, savePanelSizes() {} },
    notify: { error() {}, errorPage() {}, clearErrorPage() {} },
  }).start();
  stopHost = startFeTestRuntime({ stateSystem: shell.system, settings, prompts });
  await mount(Shortcuts, { title: 'Shortcuts' });
});
afterEach(() => {
  unmountAll();
  stopHost();
  shell.stop();
  vi.unstubAllGlobals();
});

const stored = () => settings.get<{ shortcuts: object }>({ kind: 'app' })!.shortcuts;
/** The keys that run a command in the window now */
const keysOf = (name: string) => shell.read()!.data.windowCommands.find(({ key }) => key === name)!.shortcut;
/** Each command that is listed with its keys, as a screen reader says it */
const listed = () => [...document.querySelectorAll('button[aria-label*=": "]')].map((field) => field.getAttribute('aria-label'));
const click = async (name: string) => {
  byRole('button', name).click();
  await settle();
};
async function record(field: string, key: string, held: object = { metaKey: true }) {
  byRole('button', field).focus();
  await click(field);
  await press(key, held);
  await settle();
}
async function search(text: string) {
  const field = byRole('searchbox', 'Search commands and keys') as HTMLInputElement;
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

it('lists every command with its keys, under the surface that hears it', () => {
  expect(listed()).toEqual(
    expect.arrayContaining(['New card: ⌘N', 'Find a card: ⇧⌘F', 'Sort the cards: Not set', 'Stop the reply: ⌘J', 'Next surface: ⌥⌘↓']),
  );
  expect([...document.querySelectorAll('h3')].map((heading) => heading.textContent!.trim())).toEqual(['Window', 'Board', 'Chat']);
});

it('gives a command the keys that are pressed, which work at once', async () => {
  await record('New card: ⌘N', 'm');
  expect([stored(), keysOf('mine/board/new')]).toEqual([{ 'mine/board/new': 'cmd+m' }, 'cmd+m']);
  expect(listed()).toContain('New card: ⌘M');
});

it('stores none where a command is to have no keys, and nothing where it has those it starts with', async () => {
  await click('Clear New card');
  expect([stored(), keysOf('mine/board/new')]).toEqual([{ 'mine/board/new': null }, undefined]);
  await record('New card: Not set', 'n');
  expect([stored(), keysOf('mine/board/new')]).toEqual([{}, 'cmd+n']);

  await record('Sort the cards: Not set', 's');
  await click('Reset Sort the cards');
  expect([stored(), listed().includes('Sort the cards: Not set')]).toEqual([{}, true]);
});

it('forgets every change once the person agrees to it', async () => {
  settings.set({ app: { shortcuts: { 'mine/board/new': 'cmd+m', 'gone/chat/send': 'cmd+s' } } });
  agrees = false;
  await click('Reset every shortcut');
  expect(settings.resets).toEqual([]);
  agrees = true;
  settings.answer({ status: 'refused', problems: ['The disk is full'] });
  await click('Reset every shortcut');
  expect(prompts.notices).toMatchObject([{ kind: 'error', text: 'The disk is full' }]);
  settings.answer({ status: 'saved' });
  await click('Reset every shortcut');
  expect(settings.resets.at(-1)).toEqual({ target: { kind: 'app' }, path: ['shortcuts'] });
});

it('says of two commands with the same keys which the other is, until one has others', async () => {
  await record('Sort the cards: Not set', 'n');
  const said = () =>
    [...document.querySelectorAll('[aria-invalid="true"]')].map((field) => {
      const [note] = field.getAttribute('aria-describedby')!.split(' ');
      return document.getElementById(note!)!.textContent!.match(/“.*”/)?.[0];
    });
  expect(said()).toEqual(['“Sort the cards”', '“New card”']);
  await click('Clear New card');
  expect(said()).toEqual([]);
});

it.each([
  ['its words', 'card new', ['New card: ⌘N']],
  ['its surface', 'chat', ['Stop the reply: ⌘J']],
  ['its keys as they are written', 'cmd+shift+f', ['Find a card: ⇧⌘F']],
  ['its keys as they are shown', '⇧⌘F', ['Find a card: ⇧⌘F']],
])('finds a command by %s', async (_by, text, found) => {
  await search(text);
  expect(listed()).toEqual(found);
});

it('says when no command has these words or keys', async () => {
  await search('zeppelin');
  expect(listed()).toEqual([]);
  expect(document.body.textContent).toContain('No command is called “zeppelin”');
});
