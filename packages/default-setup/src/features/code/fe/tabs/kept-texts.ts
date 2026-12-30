// The text typed into a tab that nobody saved, which is there again the next time: it is kept as a draft with what its tab
// is opened with, for as long as the tab holds it.
import type { Read } from '@apackdev/state';
import { surfaceDrafts } from '@apackdev/sdk/fe';
import { changeTab, showTab, type Tabs } from '@apackdev/ui/tabs';
import { ref } from '#generated/ref.ts';
import { isUnsaved, type EditedText } from './edited-text.ts';
import type { CodeTab, TabOf } from './tabs.ts';

/** A tab as it is opened, of a file or of a change to one, which are the two that are typed in */
type TextTab = Pick<TabOf<'file'>, 'kind' | 'id' | 'path'> | TabOf<'diff'>;

interface KeptText {
  tab: TextTab;
  text: string;
  /** What it was typed over */
  base: string;
}

const drafts = surfaceDrafts(ref('code'));
const PREFIX = 'text:';

function keptOf(id: string): KeptText | undefined {
  const kept = drafts.get(PREFIX + id) as Partial<KeptText> | undefined;
  return kept?.tab?.id === id && typeof kept.text === 'string' && typeof kept.base === 'string' ? (kept as KeptText) : undefined;
}

const keptIds = (): string[] => drafts.names().flatMap((name) => (name.startsWith(PREFIX) ? [name.slice(PREFIX.length)] : []));

/** What was typed into this tab before, as far as is known before what is on disk was read */
export function keptText(id: string): EditedText | undefined {
  const kept = keptOf(id);
  return kept && { text: kept.text, base: kept.base, disk: kept.base };
}

/** Keeps what is typed into a tab, until it is saved or taken back */
export const keepText = (tab: Read<TextTab>, edited: Read<EditedText> | undefined): void =>
  drafts.set(PREFIX + tab.id, edited && isUnsaved(edited) ? { tab, text: edited.text, base: edited.base } : undefined);

/** Lets go of what was typed into any tab but these */
export function letGoOfTextsBut(ids: readonly string[]): void {
  for (const id of keptIds()) if (!ids.includes(id)) drafts.set(PREFIX + id, undefined);
}

/** The tabs with what was typed into them: one that is not among them is opened again, behind the one in front */
export function withKeptTexts(stored: Tabs<CodeTab>): Tabs<CodeTab> {
  const kept = keptIds().flatMap((id) => keptOf(id)?.tab ?? []);
  const missing = kept.filter(({ id }) => !stored.tabs.some((tab) => tab.id === id));
  let tabs: Tabs<CodeTab> = { ...stored, tabs: [...stored.tabs, ...missing] };
  for (const { id, path } of kept) tabs = changeTab(tabs, id, { path, isUnsaved: true, isPreview: false });
  return tabs.active === undefined ? showTab(tabs, tabs.tabs[0]?.id) : tabs;
}
