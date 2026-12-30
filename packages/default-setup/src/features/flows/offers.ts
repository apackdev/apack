// What Flows offers outside its own page: what needs the person, what would end with the app, what the search across
// everything finds, and what the palette lists.
import type { AttentionItem, PaletteEntry, SearchArgs, SearchHit } from '@apackdev/sdk/define';
import { historyView, services } from '@apackdev/sdk/services';
import { searchHits } from '#features/scripts/model/search.ts';
import { findFlow, findFlows } from './find.ts';
import { attentionItem, type Notice } from './model/notices.ts';

/** What flows told the person, but for the failures of one that was turned off or deleted since */
export const attention = ({ data }: { data: { notices: readonly Notice[] } }): AttentionItem[] =>
  data.notices.filter(({ failed }) => !failed || findFlow(failed.flow)?.enabled).map(attentionItem);

/** The runs that go on: none of them outlives the app */
export const underWay = historyView(() => services.runHistory.findRuns({ status: 'active' }).map(({ label }) => `The flow “${label}”`));

export const search = (args: SearchArgs): SearchHit[] => searchHits(findFlows(), args, 'Flow');

const run = (name: string) => ({ type: 'PAGE.RUN', name });

/** What a person can ask of the page by name. Those with a `run` are its components' (`usePageCommands`) */
export const palette = [
  { id: 'new-flow', title: 'New flow', event: run('new-flow') },
  { id: 'runs', title: 'Show all flow runs', event: { type: 'PAGE.GO', name: 'runs', params: {} } },
  { id: 'pause', title: 'Pause or resume all flows', event: run('pause') },
  { id: 'run-now', title: 'Run this flow now', when: 'at.Flow', shortcut: 'cmd+enter', event: run('run-now') },
  { id: 'save', title: 'Save this flow', when: 'at.Flow', shortcut: 'cmd+s', event: run('save') },
  { id: 'undo', title: 'Undo', when: 'at.Flow', shortcut: 'cmd+z', repeats: true, event: run('undo') },
  { id: 'redo', title: 'Redo', when: 'at.Flow', shortcut: 'cmd+shift+z', repeats: true, event: run('redo') },
  { id: 'import', title: 'Import flows', event: run('import') },
  { id: 'export', title: 'Export all flows', event: run('export') },
] as const satisfies readonly PaletteEntry[];
