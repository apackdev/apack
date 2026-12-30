// What a window shows of a newer version of the app, and what a person can do about it. The main process, which has looked
// for it and installs it, is played by the bridge
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { _AppUpdate, _HostBridge } from '@apackdev/sdk/fe';
import type { UnderWay } from '@apackdev/host/fe';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import UpdateButton from '@/views/updates/UpdateButton.vue';

const goesOn = vi.hoisted(() => ({ now: undefined as unknown as { value: UnderWay } }));
vi.mock('@/runtime/under-way', async () => {
  const { shallowRef } = await import('vue');
  goesOn.now = shallowRef({ lines: [], isComplete: true });
  return { useUnderWay: () => goesOn.now };
});

const NEWER: Omit<_AppUpdate, 'step'> = {
  version: '0.5.0',
  current: '0.4.0',
  page: 'https://github.com/apackdev/apack/releases/tag/v0.5.0',
};
const AVAILABLE = { is: 'available', canInstall: true } as const;
const BUILD = 'The terminal “site”: npm run build';

const does = { install: vi.fn(), cancel: vi.fn(), restart: vi.fn() };
const openExternal = vi.fn();
let change: (update: _AppUpdate | null) => void;
let choosesInMenu: () => void;

/** The window of an app that has found this */
async function draw(step?: _AppUpdate['step']) {
  const update: _HostBridge['update'] = {
    ...does,
    get: () => Promise.resolve(step ? { ...NEWER, step } : null),
    onChange: (callback) => ((change = callback), () => {}),
    onOpen: (callback) => ((choosesInMenu = callback), () => {}),
  };
  vi.stubGlobal('electronAPI', { update, shell: { openExternal } });
  await mount(UpdateButton);
  await settle();
}
const comesTo = (step: _AppUpdate['step']) => {
  change({ ...NEWER, step });
  return settle();
};
const button = () => document.querySelector<HTMLButtonElement>('button[aria-haspopup]');
const notice = () => document.querySelector('[role="dialog"]')?.textContent;
const alert = () => document.querySelector('[role="alert"]')?.textContent;
const click = async (name: string) => {
  byRole('button', name).click();
  await settle();
};
const open = async () => {
  button()!.click();
  await settle();
};

beforeEach(() => {
  if (goesOn.now) goesOn.now.value = { lines: [], isComplete: true };
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('is nothing while there is no newer version, as in a window that has nobody to ask', async () => {
  await draw();
  expect(button()).toBeNull();
  await comesTo(AVAILABLE);
  expect(button()!.getAttribute('aria-label')).toBe('apack 0.5.0 is available');
  change(null);
  await settle();
  expect(button()).toBeNull();

  vi.stubGlobal('electronAPI', undefined);
  await mount(UpdateButton);
  expect(button()).toBeNull();
});

it('keeps what it was told while it still waited for the answer to its question', async () => {
  let answer: (update: null) => void = () => {};
  const update: _HostBridge['update'] = {
    ...does,
    get: () => new Promise((resolve) => (answer = resolve)),
    onChange: (callback) => ((change = callback), () => {}),
    onOpen: () => () => {},
  };
  vi.stubGlobal('electronAPI', { update });
  await mount(UpdateButton);
  await comesTo(AVAILABLE);
  answer(null);
  await settle();
  expect(button()!.getAttribute('aria-label')).toBe('apack 0.5.0 is available');
});

it('says what there is and what the person has, and leads to what is new', async () => {
  await draw(AVAILABLE);
  expect(notice()).toBeUndefined();
  await open();
  expect(notice()).toContain('apack 0.5.0 is available');
  expect(notice()).toContain('You have 0.4.0.');
  await click("What's new");
  expect(openExternal).toHaveBeenCalledExactlyOnceWith(NEWER.page);
  expect(does.install, 'nothing is installed by looking').not.toHaveBeenCalled();
});

it('opens when the person asks for it in the menu of the app', async () => {
  await draw(AVAILABLE);
  choosesInMenu();
  await settle();
  expect(notice()).toContain('apack 0.5.0 is available');
});

it('lists what a restart ends before the person asks for one', async () => {
  goesOn.now.value = { lines: [BUILD, 'The flow “Nightly”'], isComplete: true };
  await draw(AVAILABLE);
  await open();
  const listed = () => [...document.querySelectorAll('[role="dialog"] li')].map(({ textContent }) => textContent);
  expect(listed()).toEqual([BUILD, 'The flow “Nightly”']);
  expect(notice()).toContain("Save your work first: what isn't saved is lost.");
  expect(notice()).not.toContain('Still checking');

  goesOn.now.value = { lines: [], isComplete: false };
  await settle();
  expect(listed()).toEqual([]);
  expect(notice()).toContain('Still checking what is going on');
});

it('says how far the download is, and lets it be given up', async () => {
  await draw(AVAILABLE);
  await open();
  await click('Update and restart');
  expect(does.install).toHaveBeenCalledOnce();
  await comesTo({ is: 'downloading', part: 0.424 });
  expect(button()!.getAttribute('aria-label')).toBe('Downloading apack 0.5.0… 42%');
  expect(notice()).toContain('42%');
  await comesTo({ is: 'downloading', part: 1 });
  expect(button()!.getAttribute('aria-label')).toBe('Checking apack 0.5.0…');
  await click('Cancel');
  expect(does.cancel).toHaveBeenCalledOnce();
});

it('does not restart by itself once it was given up, though it is ready by then, until the person asks for it again', async () => {
  await draw(AVAILABLE);
  await open();
  await click('Update and restart');
  await comesTo({ is: 'downloading', part: 1 });
  await click('Cancel');
  await comesTo({ is: 'ready' });
  expect(does.restart).not.toHaveBeenCalled();

  await comesTo(AVAILABLE);
  await click('Update and restart');
  await comesTo({ is: 'downloading', part: 1 });
  await comesTo({ is: 'ready' });
  expect(does.restart).toHaveBeenCalledOnce();
});

it.each<{ when: string; asked: string[]; ready: UnderWay; isLooking?: false; restarts: boolean }>([
  { when: 'nothing goes on', asked: [], ready: { lines: [], isComplete: true }, restarts: true },
  { when: 'what goes on is what they saw', asked: [BUILD, 'x'], ready: { lines: [BUILD], isComplete: true }, restarts: true },
  { when: 'something goes on that they never saw', asked: [], ready: { lines: [BUILD], isComplete: true }, restarts: false },
  { when: 'nobody knows yet what goes on', asked: [], ready: { lines: [], isComplete: false }, restarts: false },
  { when: 'they have closed it', asked: [], ready: { lines: [], isComplete: true }, isLooking: false, restarts: false },
])('restarts by itself for the person who asked for it only while they look and know what ends ($when)', async (at) => {
  goesOn.now.value = { lines: at.asked, isComplete: true };
  await draw(AVAILABLE);
  await open();
  await click('Update and restart');
  await comesTo({ is: 'downloading', part: 0.5 });
  goesOn.now.value = at.ready;
  await settle();
  if (at.isLooking !== false) expect(notice()).toContain(at.restarts ? "apack restarts when it's done" : 'apack waits for you');
  else await press('Escape');
  await comesTo({ is: 'ready' });
  expect(does.restart).toHaveBeenCalledTimes(at.restarts ? 1 : 0);

  // It is there for the person to do whenever they are ready
  if (!notice()) await open();
  expect(does.restart).toHaveBeenCalledTimes(at.restarts ? 1 : 0);
  await click('Restart now');
  expect(does.restart).toHaveBeenCalledTimes(at.restarts ? 2 : 1);
});

it('says why the app could not restart, and does not ask for it again by itself', async () => {
  await draw({ is: 'downloading', part: 1 });
  await open();
  await comesTo({ is: 'ready' });
  expect(does.restart).toHaveBeenCalledOnce();
  await comesTo({ is: 'ready', refusal: 'Close the other copy of apack first.' });
  expect(alert()).toContain('Close the other copy of apack first.');
  expect(does.restart).toHaveBeenCalledOnce();
});

it('says why it was not installed and that the app is as it was, and tries again', async () => {
  await draw({ is: 'failed', message: "GitHub couldn't be reached. Check your connection and try again." });
  expect(button()!.getAttribute('aria-label')).toBe("apack 0.5.0 wasn't installed");
  await open();
  expect(alert()).toContain('Check your connection and try again.');
  expect(notice()).toContain('You still have 0.4.0.');
  await click('Open its page');
  expect(openExternal).toHaveBeenCalledExactlyOnceWith(NEWER.page);
  await click('Try again');
  expect(does.install).toHaveBeenCalledOnce();
});

it('leads to the page of the new version where the app can’t replace itself, and offers nothing else', async () => {
  goesOn.now.value = { lines: [BUILD], isComplete: true };
  await draw({ is: 'available', canInstall: false });
  await open();
  expect([...document.querySelectorAll('[role="dialog"] button')].map(({ textContent }) => textContent?.trim())).toEqual(['Open its page']);
  expect(notice(), 'since nothing here restarts').not.toContain(BUILD);
  await click('Open its page');
  expect(openExternal).toHaveBeenCalledExactlyOnceWith(NEWER.page);
});
