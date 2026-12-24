// What can be done with a row wherever one is listed: in a type's table, beside it, and in what the console's code answered.
import { Braces, Copy, Trash2 } from 'lucide-vue-next';
import { HOST, type DeveloperFeature } from '@apackdev/host/fe';
import { confirm, notify, useFeature } from '@apackdev/sdk/fe';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { copyText } from '../copy-text.ts';

/** `deleted` hears of each row that a person deleted here */
export function useRowActions(deleted: (id: string) => void = () => {}) {
  const { run } = useFeature<DeveloperFeature>(HOST.developer);

  async function copyJson(id: string) {
    const read = await run.rowAsJson({ id });
    if (!read.ok) notify({ kind: 'error', title: "Couldn't copy", text: read.failure.message });
    else if (read.value === null) notify({ kind: 'error', title: "Couldn't copy", text: `${id} was deleted.` });
    else await copyText(read.value, id);
  }

  const copyId = (id: string) => copyText(id, id);

  async function remove(id: string) {
    const isSure = await confirm({
      title: `Delete ${id}?`,
      text: "The row and all its links are permanently deleted. This can't be undone.",
      action: 'Delete',
      danger: true,
    });
    if (!isSure) return;
    const outcome = await run.deleteRow({ id });
    if (outcome.ok) deleted(id);
    else notify({ kind: 'error', title: `Couldn't delete ${id}`, text: outcome.failure.message });
  }

  const menuOf = (id: string): MenuItem[] => [
    { label: 'Copy as JSON', icon: Braces, run: () => void copyJson(id) },
    { label: 'Copy ID', icon: Copy, run: () => void copyId(id) },
    { separator: true },
    { label: 'Delete…', icon: Trash2, danger: true, run: () => void remove(id) },
  ];

  return { copyJson, copyId, remove, menuOf };
}
