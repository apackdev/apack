// What a window asks the Developer page's feature to do, and what it follows of it. A leaf both halves of the feature read.
import type { HostFeature } from '../commands.ts';
import type { CodeAnswer, CodeRequest, DataCatalog, DataRow, DataRows, RowsRequest, SavedQuery } from './data.ts';
import type { LogPage, LogRequest } from './logs.ts';

export type DeveloperAsks = {
  /** Runs the console's code. `code` when it is what failed, with its error as the words; `busy` while the data is replaced */
  runCode: { args: CodeRequest; answer: CodeAnswer; refuses: 'code' | 'too-long' | 'busy' };
  /** Has the user's agent write code that does what `words` say, or `model` with their API key. Nothing runs it */
  writeCode: { args: { kind: CodeRequest['kind']; words: string; model?: string }; answer: string; refuses: 'no-answer' };
  /** Keeps code under a name, instead of what that name held. Answers its id */
  saveQuery: { args: Omit<SavedQuery, 'id'>; answer: string };
  /** Deletes a row for good, with its links. Whether there was one */
  deleteRow: { args: { id: string }; answer: boolean };
  /** A row's fields as JSON, all of each, or `null` when there is no such row */
  rowAsJson: { args: { id: string }; answer: string | null };
};

export interface DeveloperViews {
  catalog(): DataCatalog;
  rows(request: RowsRequest): DataRows | null;
  row(args: { id: string }): DataRow | null;
  savedQueries(): readonly SavedQuery[];
  log(request: LogRequest): LogPage;
}

/** The feature as its page has it: `useFeature<DeveloperFeature>('host/developer')` */
export type DeveloperFeature = HostFeature<DeveloperAsks, DeveloperViews>;
