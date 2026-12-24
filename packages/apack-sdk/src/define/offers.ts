// What a feature offers outside its own pages: commands in the palette, what the search across everything finds, and what
// waits for a person. All of it is plain data. What choosing one does is an event for a surface, which as a rule is opened
// first.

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
export interface PaletteEntry<Id extends string = string> {
  /** `useFeature(…).shortcuts` has the keys it has now under this name */
  readonly id: Id;
  /** What it does, as it is listed: `New page` */
  readonly title: string;
  /**
   * The keys it starts with: `cmd+shift+p`, where `cmd` is Ctrl off a Mac. The person can change them, and changes to an
   * entry are kept by its `id`
   */
  readonly shortcut?: Shortcut;
  /**
   * It is done wherever the person is, whichever surface is open: its shortcut works there, unless that surface has another
   * command on the same keys, and choosing it opens nothing
   */
  readonly everywhere?: true;
  /**
   * The field of its surface's data that has to hold something for this to apply, or one inside it: `when: 'tabs.active'`,
   * while a tab is open; of a page, `when: 'at.Prompt'`, while it is at that place. Until then its keys are left to
   * whatever else takes them, and the palette leaves it out. `null`, `false`, `0`, an empty text and an empty list are
   * nothing
   */
  readonly when?: string;
  readonly event: OpenEvent;
  /** What letting go of the shortcut sends, for what lasts as long as its keys are held */
  readonly released?: OpenEvent;
  /** Holding the keys does it again and again, for what goes one step on. Without this one press does it once */
  readonly repeats?: true;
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
  /** Its own among what the feature finds */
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

/**
 * Why something needs a person: it waits for them to do something, it ended and they haven't seen it yet (`done`, `error`), or
 * it is there to be read (`notice`), which is shown in its own words alone
 */
export type AttentionReason = 'permission' | 'question' | 'auth' | 'waiting' | 'done' | 'error' | 'notice';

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
