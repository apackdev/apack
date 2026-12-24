// What Scripts offers outside its own page: what the search across everything finds, and what the palette lists.
import type { PaletteEntry, SearchArgs, SearchHit } from '@apackdev/sdk/define';
import { findScripts } from './find.ts';
import { searchHits } from './model/search.ts';

export const search = (args: SearchArgs): SearchHit[] => searchHits(findScripts(), args, 'Script');

const run = (name: string) => ({ type: 'PAGE.RUN', name });

/** What a person can ask of the page by name, which its components do (`usePageCommands`) */
export const palette = [
  { id: 'new-action', title: 'New action', event: run('new-action') },
  { id: 'new-prompt', title: 'New prompt', event: run('new-prompt') },
  { id: 'run', title: 'Run this script', when: 'at.Script', shortcut: 'cmd+enter', event: run('run') },
  { id: 'save', title: 'Save this script', when: 'at.Script', shortcut: 'cmd+s', event: run('save') },
  { id: 'import', title: 'Import scripts', event: run('import') },
  { id: 'export', title: 'Export every script', event: run('export') },
] as const satisfies readonly PaletteEntry[];
