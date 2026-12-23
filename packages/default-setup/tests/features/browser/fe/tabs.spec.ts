// What the browser's screen works out of its tabs
import { expect, it } from 'vitest';
import { nextGroupName, tabId, tabName, tabUp, type Tab } from '#features/browser/fe/tabs.ts';
import { zoomBeside } from '#features/browser/fe/zoom.ts';

const tabs = (ids: string): Tab[] =>
  [...ids].map((id) => ({ id: tabId(id), url: `https://${id}.example`, title: '', icon: '', isMuted: false }));
const up = (before: string, now: string, id?: string) => tabUp(tabs(before), tabs(now), id === undefined ? undefined : tabId(id));

it('keeps the tab that is up for as long as it is there', () => {
  expect(up('abc', 'cab', 'b')).toBe('b');
  expect(up('', 'abc', 'c'), 'the one that was when the window was last open').toBe('c');
});

it('has the tab after a closed one up, or else the one before it', () => {
  expect(up('abcd', 'acd', 'b')).toBe('c');
  expect(up('abcd', 'ad', 'b'), 'however many went').toBe('d');
  expect(up('abcd', 'ab', 'd')).toBe('b');
  expect(up('abcd', '', 'b')).toBeUndefined();
});

it('has the first up when none was, or none of those that were are left', () => {
  expect(up('', 'abc')).toBe('a');
  expect(up('', 'abc', 'gone')).toBe('a');
  expect(up('xy', 'abc', 'x')).toBe('a');
});

it('calls a tab by its page’s title, else by its address', () => {
  expect(tabName({ title: 'News', url: 'https://www.news.example/' })).toBe('News');
  expect(tabName({ title: '', url: 'https://www.news.example/today' })).toBe('news.example/today');
  expect(tabName({ title: '', url: '' })).toBe('New tab');
});

it('calls a new group by the first number that is free', () => {
  expect(nextGroupName([])).toBe('Group 1');
  expect(nextGroupName([{ name: 'Group 1' }, { name: 'Reading' }, { name: 'Group 3' }])).toBe('Group 2');
});

it('steps a page’s size to the next one, and no further than the last', () => {
  expect([zoomBeside(1, 'in'), zoomBeside(1, 'out')]).toEqual([1.1, 0.9]);
  expect([zoomBeside(5, 'in'), zoomBeside(0.25, 'out')]).toEqual([5, 0.25]);
  expect(zoomBeside(1.2, 'in'), 'from a size that is none of the steps').toBe(1.25);
  // A page answers with the size it was given, as far as a floating number has it
  expect([zoomBeside(1.0999999, 'in'), zoomBeside(0.6700001, 'out')]).toEqual([1.25, 0.5]);
});
