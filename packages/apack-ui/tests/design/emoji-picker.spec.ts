// @vitest-environment jsdom
// An icon chosen among the emojis, with the keyboard
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byRole, mountHeld, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import EmojiPicker from '../../src/design/EmojiPicker.vue';
import { EMOJI_GROUPS, EMOJI_WORDS } from '../../src/design/internal/emojis.ts';

afterEach(unmountAll);

const focused = () => document.activeElement!.textContent!.trim();
const icons = () => [...document.querySelectorAll('[data-icon]')].map((icon) => icon.textContent!.trim());

async function type(text: string) {
  const search = byRole('searchbox', 'Search icons') as HTMLInputElement;
  search.value = text;
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

/** Opens it with the keyboard, once its icons are there */
async function open(modelValue: string | null = null) {
  const { changes } = await mountHeld(EmojiPicker, { modelValue, label: 'Icon of Groceries' });
  byRole('button', 'Icon of Groceries').focus();
  await press('Enter');
  await vi.waitFor(() => expect(icons()).not.toEqual([]));
  expect(document.activeElement).toBe(byRole('searchbox', 'Search icons'));
  return changes;
}

describe('the icons on offer', () => {
  it('are each found by a word, and in a group once', () => {
    expect(EMOJI_GROUPS.length).toBeGreaterThan(10);
    for (const { name, emojis } of EMOJI_GROUPS) {
      expect(new Set(emojis).size, name).toBe(emojis.length);
      expect(
        emojis.filter((emoji) => !EMOJI_WORDS[emoji]),
        name,
      ).toEqual([]);
    }
  });
});

it('finds an icon by the words that are typed, chooses it, and has the focus again', async () => {
  const changes = await open();
  await type('open book');
  expect(icons()).toEqual(['📖']);
  await press('ArrowDown');
  await press('Enter');
  await settle();
  expect(changes).toEqual([['modelValue', '📖']]);
  expect(document.activeElement).toBe(byRole('button', 'Icon of Groceries'));
  expect(focused()).toBe('📖');
});

it('puts what a word begins with before what only has the letters in it', async () => {
  await open();
  await type('ear');
  const words = icons().map((icon) => EMOJI_WORDS[icon]!);
  const begins = words.map((text) => / ear/.test(` ${text}`));
  expect(begins.indexOf(false)).toBeGreaterThan(0);
  expect(begins.lastIndexOf(true)).toBeLessThan(begins.indexOf(false));
});

it('says that there is no such icon', async () => {
  await open();
  await type('no such thing');
  expect(document.querySelector('[role="dialog"]')!.textContent).toContain('No icon found');
});

it('goes through the icons as they stand, over the short last row of a group, and back to the search', async () => {
  await open();
  const [first, second] = EMOJI_GROUPS;
  await press('ArrowDown');
  expect(focused()).toBe(first!.emojis[0]);
  await press('ArrowRight');
  await press('ArrowDown');
  expect(focused()).toBe(first!.emojis[10]);
  while (first!.emojis.includes(focused())) await press('ArrowDown');
  // Its last row has two, so the second of it, and then the second of the next group
  expect(focused()).toBe(second!.emojis[1]);
  await press('ArrowUp');
  expect(focused()).toBe(first!.emojis.at(-1));

  for (let row = 0; row < Math.ceil(first!.emojis.length / 9); row++) await press('ArrowUp');
  expect(document.activeElement).toBe(byRole('searchbox', 'Search icons'));
});

it('takes the icon away, where there is one', async () => {
  const changes = await open('📌');
  expect([...document.querySelectorAll('[data-icon][aria-current]')].map((icon) => icon.textContent!.trim())).toEqual(['📌']);
  byRole('button', 'Remove the icon').focus();
  await press('Enter');
  await settle();
  expect(changes).toEqual([['modelValue', null]]);
  unmountAll();

  await open();
  expect(() => byRole('button', 'Remove the icon')).toThrow();
});
