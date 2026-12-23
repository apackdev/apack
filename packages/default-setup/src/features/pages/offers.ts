// What Pages offers outside its own page: what the search across everything finds here, and what the palette lists.
import type { PaletteEntry, SearchHit, SearchArgs } from '@apackdev/sdk/define';
import { titleOf } from './tree.ts';
import { views, type ListedPage } from './views.ts';

const asHit = (page: ListedPage): SearchHit => ({
  id: page.id,
  title: titleOf(page),
  ...(page.icon && { icon: page.icon }),
  open: { type: 'OPEN_ENTITY', id: page.id },
});

/** The pages that have the words, as the page's own search finds them, or before there are any those that were open last */
export function search({ text, limit }: SearchArgs): SearchHit[] {
  if (!text.trim()) return views.recent({ limit }).map(asHit);
  return views
    .search({ text })
    .slice(0, limit)
    .map((page) => ({ ...asHit(page), titleMarks: page.titleMarks, detail: page.text, detailMarks: page.textMarks }));
}

const run = (name: string) => ({ type: 'PAGE.RUN', name });

/** What a person can ask of the page by name. Those with a `run` are the components' (`usePageCommands`) */
export const palette = [
  { id: 'new-page', title: 'New page', event: run('new-page') },
  { id: 'new-task-list', title: 'New task list', event: run('new-task-list') },
  { id: 'search-pages', title: 'Search pages', shortcut: 'cmd+shift+f', event: run('search-pages') },
  { id: 'find', title: 'Find in this page', shortcut: 'cmd+f', event: run('find') },
  { id: 'link-folder', title: 'Show a folder on disk', event: run('link-folder') },
  { id: 'import', title: 'Import pages', event: run('import') },
  { id: 'export', title: 'Export every page', event: run('export') },
  { id: 'trash', title: 'Open the trash', event: { type: 'PAGE.GO', name: 'trash', params: {} } },
] satisfies PaletteEntry[];
