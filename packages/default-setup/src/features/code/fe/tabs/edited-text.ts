// A text in an editor against what is on disk: whether something was typed that nobody saved, and whether the disk has
// moved on under it. What a person typed stays until they save it, or say that it goes.
export interface EditedText {
  /** As it is in the editor */
  readonly text: string;
  /** What it was typed over: as it was last read, or written from here */
  readonly base: string;
  /** As last known on disk, another than `base` where it was changed under what was typed. Nothing where that is no text to edit by now */
  readonly disk: string | undefined;
}

/** What a tab says of its text */
export interface TextMarks {
  /** It holds text nobody saved */
  isUnsaved: boolean;
  /** What is on disk is not what that text was typed over */
  isBehind: boolean;
}

/** What is told to the state behind a tab of text, whatever the text is of */
export type TextEvent =
  | { type: 'TYPED'; text: string }
  | { type: 'SAVE' }
  /** Takes what is on disk in place of what was typed */
  | { type: 'TAKE_FROM_DISK' };

export type TextReport =
  /** What the tab says of its text from now on */
  | ({ type: 'TEXT_MARKED' } & TextMarks)
  /** A save has ended, with why where nothing was written */
  | { type: 'SAVED'; failure?: string };

type Report = (event: TextReport) => void;

export const isUnsaved = ({ text, base }: EditedText): boolean => text !== base;

const marksOf = (edited: EditedText | undefined): TextMarks => ({
  isUnsaved: edited !== undefined && isUnsaved(edited),
  isBehind: edited !== undefined && isUnsaved(edited) && edited.disk !== edited.base,
});

/** The text as it is `after` a change, its tab told what to say of it where that is another than before */
export function marked<After extends EditedText | undefined>(before: EditedText | undefined, after: After, report: Report): After {
  const [was, is] = [marksOf(before), marksOf(after)];
  if (was.isUnsaved !== is.isUnsaved || was.isBehind !== is.isBehind) report({ type: 'TEXT_MARKED', ...is });
  return after;
}

/** The text on disk with nothing typed over it, where it is text to edit */
export const textRead = (disk: string | undefined): EditedText | undefined =>
  disk === undefined ? undefined : { text: disk, base: disk, disk };

/** As it is once it was read again: what was typed stays, whatever the disk has by now, unless that is the same */
export const afterRead = (edited: EditedText | undefined, disk: string | undefined): EditedText | undefined =>
  edited && isUnsaved(edited) && edited.text !== disk ? { ...edited, disk } : textRead(disk);

/** As it is once a save of `written` has ended: over that where it was done, which is less than the text if more was typed since */
export function afterSave(edited: EditedText, written: string, failure: string | undefined, report: Report): EditedText {
  const after = failure === undefined ? marked(edited, { text: edited.text, base: written, disk: written }, report) : edited;
  report({ type: 'SAVED', ...(failure !== undefined && { failure }) });
  return after;
}
