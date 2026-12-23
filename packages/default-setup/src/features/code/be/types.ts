import type { Held } from '@apackdev/sdk/define';
import type { settings } from '../settings.ts';
export interface FileInfo {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size?: number;
  modifiedAt?: Date;
  extension?: string;
}

export interface DirectoryContent {
  path: string;
  files: FileInfo[];
}

export interface FileContent {
  path: string;
  content: string;
  encoding: string;
  size?: number;
  isBinary?: boolean;
  isVideo?: boolean;
  /** The file is text, but not UTF-8: `content` is what can be read of it, which is not to be written over it */
  isOtherEncoding?: boolean;
}

export interface CodeSystemError {
  code: 'NOT_FOUND' | 'PERMISSION_DENIED' | 'INVALID_PATH' | 'IO_ERROR' | 'FILE_TOO_LARGE' | 'SEARCH_ERROR';
  message: string;
  path?: string;
}

export interface SearchOptions {
  query: string;
  path: string;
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

export interface SearchProgress {
  filesSearched: number;
  totalFiles: number;
  currentFile?: string;
}

export interface QuickOpenResult {
  path: string;
  relativePath: string;
  name: string;
  type: 'file' | 'directory';
  extension?: string;
  score?: number;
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

export interface CodeSystemContext {
  baseDirectory: string | null;
  /**
   * The default directory the settings named when this system last heard them. The settings arrive whenever any of
   * the code settings change, the browsed `baseDirectory` included, so only a new default moves the explorer.
   */
  defaultBaseDirectory: string | null;
  /**
   * The folder the user opened, which the repository picker lists the repositories under: the base directory, until
   * the picker moves it into one of them
   */
  openedDirectory: string | null;
}
