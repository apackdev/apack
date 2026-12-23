// What the browser's screen draws, as its views give it: which tab is up, and what a tab and a group are called.
import type { PackNet } from '#generated/state.ts';
import { shownAddress } from '../address.ts';

type Views = PackNet['views']['browser'];
export type Tab = Views['tabs']['result']['tabs'][number];
export type Group = Views['tabs']['result']['groups'][number];
export type Bookmark = Views['bookmarks']['result'][number];
export type Suggestion = Views['suggestions']['result'][number];

/** The main process and the kit's strip know a tab by an id that is any text to them */
export const tabId = (id: string) => id as Tab['id'];

/**
 * The tab that is up once the tabs have changed: the one that was, and when that is gone the one after it, or else the
 * one before.
 */
export function tabUp(before: readonly Tab[], now: readonly Tab[], up: Tab['id'] | undefined): Tab['id'] | undefined {
  const at = before.findIndex((tab) => tab.id === up);
  const beside = at === -1 ? [] : [...before.slice(at + 1), ...before.slice(0, at).reverse()];
  const isThere = (id: Tab['id'] | undefined) => now.some((tab) => tab.id === id);
  return isThere(up) ? up : (beside.find((tab) => isThere(tab.id)) ?? now[0])?.id;
}

export const tabName = ({ title, url }: Pick<Tab, 'title' | 'url'>): string => title || shownAddress(url) || 'New tab';

/** The first number no group is called by */
export function nextGroupName(groups: readonly Pick<Group, 'name'>[]): string {
  const isTaken = (name: string) => groups.some((group) => group.name === name);
  let number = 1;
  while (isTaken(`Group ${number}`)) number++;
  return `Group ${number}`;
}
