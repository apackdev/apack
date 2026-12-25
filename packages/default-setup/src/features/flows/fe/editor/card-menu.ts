import type { MenuItem } from '@apackdev/ui/design/Menu';
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-vue-next';
import type { useEditor } from './use-editor.ts';

/** What can be done with a card, for a right click on it and for the button beside its form */
export function cardMenu({ duplicate, move, canMove, remove }: ReturnType<typeof useEditor>, id: string): MenuItem[] {
  return [
    { label: 'Duplicate', icon: Copy, shortcut: 'cmd+d', run: () => duplicate(id) },
    { label: 'Move up', icon: ArrowUp, shortcut: 'alt+up', disabled: !canMove(id, 'up'), run: () => void move(id, 'up') },
    { label: 'Move down', icon: ArrowDown, shortcut: 'alt+down', disabled: !canMove(id, 'down'), run: () => void move(id, 'down') },
    { separator: true },
    { label: 'Delete', icon: Trash2, shortcut: 'backspace', danger: true, run: () => remove(id) },
  ];
}
