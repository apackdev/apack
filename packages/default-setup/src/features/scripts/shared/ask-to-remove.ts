// What asks before scripts or flows are deleted, or made what their pack ships again: which of the two it is depends on where
// each came from.
import { confirm } from '@apackdev/sdk/fe';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { formatCount } from '@apackdev/ui/format';
import { RotateCcw, Trash2 } from 'lucide-vue-next';
import type { ScriptItem } from '../model/items.ts';

interface Removable {
  label: string;
  origin: ScriptItem['origin'];
}

/** The menu's row for it, or nothing where all of them are as their packs ship them */
export function removalItem(meant: readonly Removable[], run: () => void): MenuItem | undefined {
  if (meant.every(({ origin }) => origin === 'shipped')) return undefined;
  const isReset = meant.every(({ origin }) => origin !== 'own');
  return { label: isReset ? 'Reset…' : 'Delete…', icon: isReset ? RotateCcw : Trash2, danger: true, run };
}

/** Whether the person means it. What they made is deleted, what they changed is reset, and what is as it was shipped stays */
export function askToRemove(noun: 'script' | 'flow', meant: readonly Removable[]): Promise<boolean> {
  const own = meant.filter(({ origin }) => origin === 'own');
  const edited = meant.filter(({ origin }) => origin === 'edited');
  const named = (items: readonly Removable[]) => (items.length === 1 ? `“${items[0]!.label}”` : formatCount(items.length, noun));
  if (own.length === 0) {
    const text = `What you changed in ${edited.length === 1 ? 'it' : 'them'} is lost, for good.`;
    return confirm({ title: `Reset ${named(edited)}?`, text, action: 'Reset', danger: true });
  }
  const title = edited.length === 0 ? `Delete ${named(own)}?` : `Delete ${named(own)} and reset ${named(edited)}?`;
  return confirm({ title, text: "It can't be undone.", action: 'Delete', danger: true });
}
