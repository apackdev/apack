// What frontend code tells a person and asks them, from a component or from a surface's state alike. The window draws
// all of it, over whatever is open, and one question at a time.
import { boundFeHost } from '../runtime/fe-host.ts';

/** Something a person should know and need do nothing about. It goes away by itself */
export interface Notice {
  kind: 'info' | 'success' | 'warning' | 'error';
  title: string;
  text?: string;
  /** A short way to what can be done about it, which can be done elsewhere too: the notice may be gone by then */
  action?: { label: string; run(): void };
}

export interface Confirmation {
  /** The question, naming what it is about: `Delete “Groceries”?` */
  title: string;
  /** What follows, above all what can't be undone */
  text?: string;
  /** The verb on the button: `Delete` */
  action: string;
  /** It destroys something. The button says so, and Enter alone doesn't press it */
  danger?: boolean;
  /** Something else to do first, or in its place: `Back up first`. It answers the question with no, and runs */
  instead?: { label: string; run(): void };
}

export interface Question {
  title: string;
  /** The field's name, where the title doesn't say it */
  label?: string;
  /** What the field holds at first, selected so that typing replaces it */
  value?: string;
  placeholder?: string;
  /** The verb on the button: `Rename` */
  action: string;
  /** What is wrong with an answer, in words for the person, or nothing where it can be given */
  validate?(answer: string): string | undefined;
}

/** The window's part of the frontend's port that draws these. The renderer binds it as `prompts` with `bindFeHost` */
export interface ShellPrompts {
  /** Answers what takes the notice away before its time, for when what it says or offers isn't so any more */
  notify(notice: Notice): () => void;
  /** Whether the person did choose the action. `false` when they backed out, and when the window's shell stops first */
  confirm(confirmation: Confirmation): Promise<boolean>;
  /** What they wrote, trimmed and never empty. `undefined` when they backed out, and when the window's shell stops first */
  ask(question: Question): Promise<string | undefined>;
}

export const notify: ShellPrompts['notify'] = (notice) => boundFeHost().prompts.notify(notice);
export const confirm: ShellPrompts['confirm'] = (confirmation) => boundFeHost().prompts.confirm(confirmation);
export const ask: ShellPrompts['ask'] = (question) => boundFeHost().prompts.ask(question);
