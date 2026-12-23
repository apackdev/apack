// The menu of a thread, or of all that are selected, wherever they are shown. What applies to them is said here alone. A
// place adds what only it can do.
import type { MenuItem } from '@apackdev/ui/design/Menu';
import {
  Archive,
  ArchiveRestore,
  CircleDot,
  Copy,
  CornerDownRight,
  FileText,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Shapes,
  Trash2,
} from 'lucide-vue-next';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import type { ThreadsSettings } from '#generated/types.ts';
import { dotOf } from './components/dot-of.ts';
import { archive, bringBack, nameOf, openArtifacts, openDetails, remove, setParent, setPinned, setStatus } from './thread-actions.ts';

export interface ThreadMenuPlace {
  /** Opens a thread's chat, as this place does */
  openChat?(threadId: string): void;
  /** Lets its name be edited where it is */
  rename?(threadId: string): void;
  /** Its own menu pins and unpins it already */
  pins?: boolean;
  /** It is the thread's own page, which shows its details already, to edit */
  isOwnPage?: boolean;
  /** What only this place can do with them */
  own?: readonly MenuItem[];
  /** The threads there are to put them under */
  parents?: readonly ThreadRow[];
}

type Settings = Pick<ThreadsSettings, 'statuses' | 'skipArchiveConfirm'>;

export function threadMenu(threads: readonly ThreadRow[], settings: Settings | undefined, place: ThreadMenuPlace = {}): MenuItem[] {
  const [first] = threads;
  if (!first) return [];
  /** Only when they are one */
  const one = threads.length === 1 && first;
  const { openChat, rename, isOwnPage, own = [] } = place;
  const parents = place.parents?.filter((parent) => threads.every(({ id }) => id !== parent.id)) ?? [];
  const statuses = statusEntries(threads, settings);
  const areArchived = threads.every(({ archived }) => archived);
  const arePinned = threads.every(({ pinned }) => pinned);
  const isAnyPinned = threads.some(({ pinned }) => pinned);
  const isAsked = !settings?.skipArchiveConfirm;

  return sections(
    [
      one && openChat && { label: 'Open chat', icon: MessageSquare, run: () => openChat(one.id) },
      one && !isOwnPage && { label: 'Details', icon: FileText, run: () => openDetails(one.id) },
      one && { label: 'Artifacts', icon: Shapes, run: () => openArtifacts(one.id) },
    ],
    [
      one && rename && { label: 'Rename', icon: Pencil, shortcut: 'f2', run: () => rename(one.id) },
      statuses.length > 0 && !isOwnPage && { label: 'Status', icon: CircleDot, items: statuses },
      parents.length > 0 && {
        label: 'Put under',
        icon: CornerDownRight,
        items: parents.map((parent) => ({ label: nameOf(parent), run: () => void setParent(threads, parent) })),
      },
      { label: one ? 'Copy short code' : 'Copy short codes', icon: Copy, run: () => copyCodes(threads) },
    ],
    own,
    [
      !areArchived
        && !place.pins
        && (arePinned
          ? { label: 'Unpin', icon: PinOff, run: () => void setPinned(threads, false) }
          : { label: 'Pin', icon: Pin, run: () => void setPinned(threads, true) }),
      areArchived
        ? { label: 'Bring back', icon: ArchiveRestore, run: () => void bringBack(threads) }
        : !isAnyPinned && { label: 'Archive', icon: Archive, run: () => void archive(threads, isAsked) },
      !isAnyPinned && { label: 'Delete', icon: Trash2, danger: true, run: () => void remove(threads) },
    ],
  );
}

/** Each status there is, for them all to have */
export const statusEntries = (threads: readonly ThreadRow[], settings: Pick<Settings, 'statuses'> | undefined): MenuItem[] =>
  (settings?.statuses ?? []).map(({ label, color }) => ({
    label,
    icon: dotOf(color),
    checked: threads.every(({ status }) => status === label),
    run: () => void setStatus(threads, label),
  }));

const copyCodes = (threads: readonly ThreadRow[]) =>
  void navigator.clipboard.writeText(threads.map(({ shortCode }) => shortCode).join('\n'));

/** Those entries of each section that apply, with a line between two sections that have any */
function sections(...all: readonly (readonly (MenuItem | false | undefined)[])[]): MenuItem[] {
  return all
    .map((items) => items.filter((item) => item !== undefined && item !== false))
    .filter((items) => items.length > 0)
    .flatMap((items, index) => (index === 0 ? items : [{ separator: true } as const, ...items]));
}
