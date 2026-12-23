// What was typed finds a command by the words of its name, and what a person uses comes first among equals.
import { expect, it } from 'vitest';
import { rank } from '../../../../../src/features/application/fe/palette/rank.ts';
import { weightOf, withUse, type Uses } from '../../../../../src/features/application/fe/palette/uses.ts';

const DAY = 24 * 60 * 60 * 1000;

const items = [
  { key: 'reopen', title: 'Reopen a closed tab', label: 'Browser' },
  { key: 'tab', title: 'New tab', label: 'Browser' },
  { key: 'page', title: 'New page', label: 'Pages' },
  { key: 'tabs', title: 'Tab: close', label: 'Code' },
  { key: 'panel', title: 'Hide the side-panel', label: 'App' },
  { key: 'établi', title: 'Établi', label: 'App' },
];
const found = (text: string, uses: Record<string, number> = {}) => rank(items, text, (key) => uses[key] ?? 0).map(({ key }) => key);

it('is everything while nothing is typed, the most used first', () => {
  expect(found('')).toEqual(items.map(({ key }) => key));
  expect(found('  ', { page: 1, tabs: 3 }).slice(0, 3)).toEqual(['tabs', 'page', 'reopen']);
});

it('puts a name that is it first, then one that begins with it, one whose words do, and one it is somewhere in', () => {
  const names = ['A list of tabs', 'Stable', 'Tabs', 'Tab'].map((title) => ({ key: title, title }));
  expect(rank(names, 'tab', () => 0).map(({ key }) => key)).toEqual(['Tab', 'Tabs', 'A list of tabs', 'Stable']);
});

it('finds every word, in any order, in what it is listed under too', () => {
  expect(found('tab new')).toEqual(['tab']);
  expect(found('browser tab')).toEqual(['reopen', 'tab']);
  expect(found('side pan')).toEqual(['panel']);
  expect(found('ÉTA')).toEqual(['établi']);
  expect(found('new nothing')).toEqual([]);
});

it('puts what is used above its equals, and never above a better match', () => {
  expect(found('new')).toEqual(['tab', 'page']);
  expect(found('new', { page: 1 })).toEqual(['page', 'tab']);
  expect(found('tab', { reopen: 9 })).toEqual(['tabs', 'reopen', 'tab', 'établi']);
});

it('counts what is used often above what was used lately, until long after', () => {
  const start = Date.UTC(2026, 0, 1);
  let uses: Uses = {};
  for (let day = 0; day < 5; day++) uses = withUse(uses, 'daily', start + day * DAY);
  uses = withUse(uses, 'once', start + 5 * DAY);
  const order = (now: number) => ['once', 'daily', 'never'].sort((a, b) => weightOf(uses, b, now) - weightOf(uses, a, now));
  expect(order(start + 5 * DAY)).toEqual(['daily', 'once', 'never']);
  uses = withUse(uses, 'once', start + 40 * DAY);
  expect(order(start + 40 * DAY)).toEqual(['once', 'daily', 'never']);
});

it('forgets what is used least once there is more than can say anything', () => {
  let uses: Uses = withUse(withUse({}, 'often', 0), 'often', 0);
  for (let index = 0; index < 1000; index++) uses = withUse(uses, `thing ${index}`, index);
  expect(Object.keys(uses).length).toBeLessThan(500);
  expect(weightOf(uses, 'often', 1000)).toBeGreaterThan(1.9);
  expect(weightOf(uses, 'thing 999', 1000)).toBeGreaterThan(0);
  expect(weightOf(uses, 'thing 0', 1000)).toBe(0);
});
