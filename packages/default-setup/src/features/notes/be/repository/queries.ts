import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';

import type { NoteDTO, NoteSummary, RecentNote } from '../types.ts';
import type { Note } from '../../entities.ts';

function toDTO(note: Note): NoteDTO {
  // Find parent: who CONTAINS this note?
  const parentId = query.ids(note.id).in('contains', 'Note').first() ?? null;

  // Count children: what does this note CONTAIN?
  const childCount = query.ids(note.id).out('contains', 'Note').count();

  return {
    id: note.id,
    title: note.title,
    content: note.content,
    icon: note.icon ?? null,
    noteType: note.noteType ?? 'document',
    completed: note.completed ?? false,
    hideCompletedChildren: note.hideCompletedChildren ?? false,
    parentId,
    displayOrder: note.displayOrder,
    savedDisplayOrder: note.savedDisplayOrder ?? null,
    childCount,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt!,
    lastSeen: note.lastSeen ?? 0,
    favorite: note.favorite ?? false,
    ...(note.trashedAt ? { trashedAt: note.trashedAt } : {}),
  };
}

/** The fields a summary reads: never `content`, `updatedAt` or `lastSeen`, which typing in a note moves */
const SUMMARY_FIELDS = [
  'title',
  'icon',
  'noteType',
  'completed',
  'hideCompletedChildren',
  'displayOrder',
  'savedDisplayOrder',
  'favorite',
  'createdAt',
  'trashedAt',
] as const;

type SummaryRow = Pick<Note, 'id' | (typeof SUMMARY_FIELDS)[number]> & { trashedAt?: number };

/** The notes as the tree shows them, each one's parent and child count read for all of them in two reads */
function toSummaries(notes: SummaryRow[]): NoteSummary[] {
  const ids = notes.map((note) => note.id);
  if (!ids.length) return [];
  // A note's parent is the first note that CONTAINS it, its children the notes it CONTAINS, each counted once
  const parents = new Map<string, IdOf>();
  for (const { source, target } of query.ids(ids).inEdges('contains', 'Note')) {
    if (source !== target && !parents.has(target)) parents.set(target, source);
  }
  const children = new Map<string, Set<string>>();
  for (const { source, target } of query.ids(ids).outEdges('contains', 'Note')) {
    if (source !== target) children.set(source, (children.get(source) ?? new Set()).add(target));
  }
  return notes.map((note) => summaryOf(note, parents.get(note.id) ?? null, children.get(note.id)?.size ?? 0));
}

function summaryOf(note: SummaryRow, parentId: IdOf | null, childCount: number): NoteSummary {
  return {
    id: note.id,
    title: note.title,
    icon: note.icon ?? null,
    noteType: note.noteType ?? 'document',
    completed: note.completed ?? false,
    hideCompletedChildren: note.hideCompletedChildren ?? false,
    parentId,
    displayOrder: note.displayOrder,
    savedDisplayOrder: note.savedDisplayOrder ?? null,
    childCount,
    createdAt: note.createdAt,
    favorite: note.favorite ?? false,
    ...(note.trashedAt ? { trashedAt: note.trashedAt } : {}),
  };
}

export const noteQueries = {
  /** One note as the tree shows it */
  summary: (id: IdOf): NoteSummary | undefined => {
    const note = query
      .ids(id)
      .ofType('Note')
      .pickOne([...SUMMARY_FIELDS]);
    return note ? toSummaries([note as SummaryRow])[0] : undefined;
  },

  /** Every note as the tree shows it */
  summaries: (): NoteSummary[] => toSummaries(query('Note').pick([...SUMMARY_FIELDS]) as SummaryRow[]),

  /** The notes in the trash, as the trash lists them */
  trashedSummaries: (): NoteSummary[] => toSummaries(query.trashed('Note').pick([...SUMMARY_FIELDS]) as SummaryRow[]),

  /** The notes whose title holds `text`, ignoring case, as a search lists them */
  search: (text: string): NoteSummary[] => {
    const wanted = text.trim().toLowerCase();
    if (!wanted) return [];
    const notes = query('Note').pick([...SUMMARY_FIELDS]) as SummaryRow[];
    return toSummaries(notes.filter((note) => (note.title || '').toLowerCase().includes(wanted)));
  },

  /** What the welcome page lists: the `limit` notes seen last, and the favourites */
  recent: (limit: number): { recent: RecentNote[]; favorites: RecentNote[] } => {
    const notes = query('Note').pick(['title', 'icon', 'noteType', 'updatedAt', 'lastSeen', 'favorite']) as Array<
      Pick<Note, 'id' | 'title' | 'icon' | 'noteType' | 'updatedAt' | 'lastSeen' | 'favorite'>
    >;
    const shown = (note: (typeof notes)[number]): RecentNote => ({
      id: note.id,
      title: note.title,
      icon: note.icon ?? null,
      noteType: note.noteType ?? 'document',
      updatedAt: note.updatedAt!,
    });
    return {
      recent: notes
        .filter((note) => (note.lastSeen ?? 0) > 0)
        .sort((a, b) => b.lastSeen - a.lastSeen)
        .slice(0, limit)
        .map(shown),
      favorites: notes.filter((note) => note.favorite).map(shown),
    };
  },

  byId: (id: IdOf): Note | undefined => query.ids(id).ofType('Note').pickOne() ?? undefined,

  byIdDTO: (id: IdOf): NoteDTO | undefined => {
    const note = query.ids(id).ofType('Note').pickOne();
    return note ? toDTO(note) : undefined;
  },

  all: (): Note[] => query('Note').pickAll(),

  allDTOs: (): NoteDTO[] => {
    const notes = query('Note').pickAll();
    return notes.map(toDTO);
  },

  children: (parentId: IdOf): NoteDTO[] => {
    const childIds = query.ids(parentId).out('contains', 'Note').ids();
    return childIds
      .map((id) => query.ids(id).ofType('Note').pickOne())
      .filter((n): n is Note => n !== undefined)
      .map(toDTO);
  },

  /** The notes above this one, its root first */
  ancestorChain: (noteId: IdOf): NoteDTO[] => query.ids(noteId).ancestors('contains', 'Note').pickAll().reverse().map(toDTO),

  referencedBy: (noteId: IdOf): IdOf[] => query.ids(noteId).in('references', 'Note').ids(),

  trashedDTOs: (): NoteDTO[] => (query.trashed('Note').pickAll() as Note[]).map(toDTO),

  expiredSoftDeleted: (maxAgeDays: number): Note[] =>
    query
      .trashed('Note')
      .where('trashedAt', (at) => typeof at === 'number' && at < Date.now() - maxAgeDays * 24 * 60 * 60 * 1000)
      .pickAll() as Note[],
} as const;
