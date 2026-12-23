// What a feature offers outside its own pages: commands in the palette, what the search across everything finds, and what
// waits for a person. All of it is plain data. What choosing one does is an event, sent to a surface that is opened first.

import type { Shortcut } from '../utils/shortcut.ts';

/**
 * An event as data. A page hears `{ type: 'OPEN_ENTITY', id }` for a type it `opens`, `{ type: 'PAGE.GO', name, params }`
 * for one of its places, and `{ type: 'PAGE.RUN', name }` for what a component in it does by that name (`usePageCommands`)
 */
export interface OpenEvent {
  readonly type: string;
  readonly [field: string]: unknown;
}

/** Something a surface does, by name: from the palette, or by its shortcut */
export interface PaletteEntry {
  readonly id: string;
  /** What it does, as it is listed: `New page` */
  readonly title: string;
  /**
   * The keys it starts with: `cmd+shift+p`, where `cmd` is Ctrl off a Mac. The person can change them, and changes to an
   * entry are kept by its `id`
   */
  readonly shortcut?: Shortcut;
  /** The shortcut works in every surface, unless the one that is open has another command on the same keys */
  readonly everywhere?: true;
  readonly event: OpenEvent;
  /** What letting go of the shortcut sends, for what lasts as long as its keys are held */
  readonly released?: OpenEvent;
}

/** Where in a text something was found: from this character up to that one */
export type Mark = readonly [from: number, to: number];

/** What is searched for, and how many hits are shown at most */
export interface SearchArgs {
  readonly text: string;
  readonly limit: number;
}

/** What choosing something does */
interface Opens {
  /** What the surface is sent */
  readonly open: OpenEvent;
  /** The feature whose surface that is, where it isn't its own */
  readonly surface?: string;
}

/** One thing a search found */
export interface SearchHit extends Opens {
  /** Its own among what the feature finds, and the same each time: what was opened before is listed first */
  readonly id: string;
  readonly title: string;
  /** One line more: where it is, or the words around what was found */
  readonly detail?: string;
  /** An emoji, in place of the feature's icon */
  readonly icon?: string;
  /** What was found, in either text. Without them, the words that were typed are marked */
  readonly titleMarks?: readonly Mark[];
  readonly detailMarks?: readonly Mark[];
}

/** Why something needs a person: it waits for them to do something, or it ended and they haven't seen it yet (`done`, `error`) */
export type AttentionReason = 'permission' | 'question' | 'auth' | 'waiting' | 'done' | 'error';

/** One thing that needs a person, for as long as it does */
export interface AttentionItem extends Opens {
  /** Its own among the feature's, and another one each time the same thing needs them again: they are told of each once */
  readonly id: string;
  readonly reason: AttentionReason;
  /** Who needs them: `THR-12 Fix the sign-in`, `Terminal 2, codex` */
  readonly title: string;
  /** What for, in one line of plain text */
  readonly detail?: string;
  /** When it began, in milliseconds since the Unix epoch */
  readonly since: number;
}
