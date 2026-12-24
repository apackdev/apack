import type { ActionParameter, TemplateInput } from '@apackdev/sdk';
import type { Held } from '@apackdev/sdk/define';
import type { settings } from '../settings.ts';

/** One thing in a folder. A link is a file, whatever it leads to */
export interface FileInfo {
  name: string;
  path: string;
  type: 'file' | 'directory';
  extension?: string;
}

/** A file as an editor shows it */
export interface FileContent {
  /**
   * What it was read as. A text in another encoding than UTF-8 is not to be written over the file: `content` is what can
   * be read of it. Of the binary files, only the images and the videos are shown
   */
  kind: 'text' | 'other-encoding' | 'image' | 'video' | 'binary';
  /** Its text, or of an image a URL that holds it. Nothing for a video or another binary file */
  content: string;
  size: number;
  /** Tells this version of the file from another, for `waitForChange` */
  version: string;
}

/** Why something was not done to a file, and which file that was */
export interface FileFailure {
  code: 'NOT_FOUND' | 'PERMISSION_DENIED' | 'INVALID_PATH' | 'IO_ERROR' | 'FILE_TOO_LARGE';
  path: string;
}

/** A search in the files of a folder. The patterns are globs of the files to search and to leave out, with commas between */
export interface FileSearch {
  folder: string;
  query: string;
  includePattern?: string;
  excludePattern?: string;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  useRegex?: boolean;
}

/** A line the text was found in */
export interface SearchMatch {
  line: number;
  /** Where in the line the first of them starts, counted from 1 as an editor counts columns */
  column: number;
  /** The line, or of a long one the part around the first of them */
  lineText: string;
  /** Each place in `lineText` the text was found, in the order they stand there */
  ranges: Array<{ start: number; end: number }>;
}

export interface SearchResult {
  path: string;
  matches: SearchMatch[];
}

/** An action or a prompt as its code is edited in a tab */
export interface CodeScript {
  name: string;
  code: string;
  /** What the code is given, by name */
  params: Record<string, ActionParameter | TemplateInput>;
}

export interface TerminalScript {
  id: string;
  label: string;
  command: string;
}

// Settings types
export type CodeSettings = Held<typeof settings>;

export type CodeConnectedData = {
  baseDirectory: string | null;
  /** The folder the user opened, which the repository picker lists the repositories under */
  openedDirectory: string | null;
  settings?: CodeSettings;
};
