// @vitest-environment jsdom
// The card that a person is shown around by, over a way of two stops: what it says and when, and what they can do meanwhile.
// The way through the real app, and the keys, are held there: tests/e2e/ui/tour.spec.ts
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byRole, mount, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import type { Chapter } from '#extensions/tour/fe/walk.ts';
import Tour from '../../../src/extensions/tour/fe/Tour.vue';
import { draw, fillInScreen, pass, place } from './_support/screen.ts';

const { showChat, logged, walk } = vi.hoisted(() => ({
  showChat: vi.fn(),
  logged: vi.fn(),
  walk: { chapters: [] as Chapter[] },
}));
vi.mock('@apackdev/sdk/fe', async (original) => ({
  ...(await original<typeof import('@apackdev/sdk/fe')>()),
  useShell: () => ({ showChat }),
}));
vi.mock('@apackdev/sdk/events', async (original) => ({
  ...(await original<typeof import('@apackdev/sdk/events')>()),
  createLogger: () => ({ error: logged }),
}));
vi.mock('#extensions/tour/fe/walk.ts', () => ({
  START: { title: 'Shall we?', text: 'I drive.' },
  END: { title: 'That was it', text: 'Your turn.' },
  get CHAPTERS() {
    return walk.chapters;
  },
}));

const about = (selector: string) => Object.assign(() => document.querySelector<HTMLElement>(selector) ?? undefined, { what: selector });
const stop = (name: string, title: string, selector: string): Chapter => ({
  name,
  play: ({ say }) => say({ title, text: 'A few words.', about: about(selector) }),
});

const close = vi.fn();
beforeEach(async () => {
  fillInScreen();
  vi.stubGlobal('electronAPI', { windowControls: { close } });
  draw('<div id="app"><button>Send</button><main></main></div>');
  place(document.querySelector('main')!, 0, 0, 500, 768);
  place(document.querySelector('#app button')!, 600, 600, 100, 30);
  walk.chapters = [stop('Threads', 'Here is a thread', 'main'), stop('Agents', 'It works', '#app button')];
  await mount(Tour);
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const app = () => document.querySelector<HTMLElement>('#app')!;
const press = async (name: string) => {
  byRole('button', name).click();
  await settle();
};
/** What the card says, a line for each of its texts */
const said = () => Array.from(document.querySelectorAll('[aria-label="Tour"] :is(p, h2)'), (one) => one.textContent);
/** What it takes to read a caption as short as these */
const READING = 2_600;

it('begins when the person says so, who can use nothing else until then', async () => {
  expect(byRole('dialog', 'Tour')).toBeDefined();
  expect(said()).toEqual(['Shall we?', 'I drive.']);
  expect(document.activeElement).toBe(byRole('button', 'Start'));
  expect(app().inert).toBe(true);

  await press('Start');
  expect(byRole('region', 'Tour')).toBeDefined();
  expect(said()).toEqual(['1 of 2 · Threads', 'Here is a thread', 'A few words.']);
  expect(app().inert, 'the app is used from here on').toBe(false);
});

it('goes on by itself once each caption can have been read, to the end', async () => {
  await press('Start');
  await pass(READING - 100);
  expect(said()).toContain('Here is a thread');
  await pass(100);
  expect(said()).toEqual(['2 of 2 · Agents', 'It works', 'A few words.']);
  await pass(READING);
  expect(said()).toEqual(['That was it', 'Your turn.']);
  expect(document.activeElement).toBe(byRole('button', 'Go to my apack'));
  expect(app().inert).toBe(true);
});

it('says what comes next while it is done, once that can have been read', async () => {
  const pressed = vi.fn();
  const [first, second] = walk.chapters;
  const play: Chapter['play'] = async (guide) => {
    await guide.begin('Now this');
    pressed();
    await second!.play(guide);
  };
  walk.chapters = [first!, { ...second!, play }];
  await press('Start');
  await pass(READING);
  expect(said()).toEqual(['2 of 2 · Agents', 'Now this']);
  expect(pressed).not.toHaveBeenCalled();
  await pass(500);
  expect(pressed).toHaveBeenCalledOnce();
  expect(said()).toEqual(['2 of 2 · Agents', 'It works', 'A few words.']);
});

it('waits while it is paused, and goes on sooner with Next', async () => {
  await press('Start');
  await press('Pause');
  await pass(60_000);
  expect(said()).toContain('Here is a thread');
  await press('Go on');
  await pass(READING);
  expect(said()).toContain('It works');
  await press('Next');
  expect(said()).toContain('That was it');
});

it('is paused by a press anywhere beside the card, and not by one on it', async () => {
  await press('Start');
  const card = byRole('region', 'Tour');
  card.querySelector('h2')!.click();
  await settle();
  expect(byRole('button', 'Pause')).toBeDefined();
  card.parentElement!.click();
  await settle();
  expect(byRole('button', 'Go on')).toBeDefined();
  await pass(60_000);
  expect(said()).toContain('Here is a thread');
});

it('goes right beside what it talks of, and stays there while something not far from it is used', async () => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(350);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(150);
  const at = () => byRole('region', 'Tour').getAttribute('style');
  const [first, second] = walk.chapters;
  const pressed = vi.fn();
  document.querySelector('#app button')!.addEventListener('click', pressed);
  const play: Chapter['play'] = async (guide) => {
    await guide.begin('Now this');
    await guide.press(about('#app button'));
    await second!.play(guide);
  };
  walk.chapters = [first!, { ...second!, play }];
  await press('Start');
  expect(at()).toBe('left: 517px; top: 48px;');
  await pass(READING + 1_400);
  expect(pressed).toHaveBeenCalledOnce();
  expect(at()).toBe('left: 517px; top: 48px;');
  await pass(500);
  expect(said()).toContain('It works');
  expect(at()).toBe('left: 233px; top: 595px;');
});

it('reads the next caption at its own pace after Next', async () => {
  await press('Start');
  await press('Next');
  await pass(READING - 100);
  expect(said()).toContain('It works');
});

it('leaves the focus nowhere in the app where the next press would show it', async () => {
  document.querySelector<HTMLElement>('#app button')!.focus();
  await press('Start');
  expect(document.activeElement).toBe(document.body);
});

it('passes over what cannot be shown, and says why in the log', async () => {
  walk.chapters = [{ name: 'Threads', play: () => Promise.reject(new Error('There is no button New')) }, walk.chapters[1]!];
  await press('Start');
  expect(said()).toEqual(['2 of 2 · Agents', 'It works', 'A few words.']);
  expect(logged).toHaveBeenCalledExactlyOnceWith(`"Threads" can't be shown: There is no button New`);
});

it.each([
  ['at the end', async () => void (await press('Next'), await press('Next'))],
  ['once it is paused', () => press('Pause')],
])('leaves the copy to the person %s, with the way back in the header', async (_when, comeThere) => {
  await press('Start');
  await comeThere();
  await press('Look around');
  expect(document.querySelector('aside[aria-label="Tour"]')?.textContent).toContain(
    'This is the copy from the tour. Nothing in it is real.',
  );
  expect(app().inert).toBe(false);
  expect(showChat, 'which a stop may have shut').toHaveBeenCalledOnce();
  await pass(60_000);
  expect(document.querySelector('[role="dialog"], [role="region"]')).toBeNull();
  expect(logged).not.toHaveBeenCalled();

  await press('Go to my apack');
  expect(close).toHaveBeenCalledOnce();
});

it.each([
  ['before it begins', async () => {}],
  ['on the way', () => press('Start')],
])('closes with its window %s', async (_when, comeThere) => {
  await comeThere();
  await press('Close the tour');
  expect(close).toHaveBeenCalledOnce();
});
