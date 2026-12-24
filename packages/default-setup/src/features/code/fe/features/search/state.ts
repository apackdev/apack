// The search's part of the Code surface: what is in its box, the search for it, and what was found.
import { given, type Read } from '@apackdev/state';
import { state } from '#generated/fe.ts';
import type { SearchResult } from '#features/code/be/types.ts';

export interface SearchOptions {
  includePattern: string;
  excludePattern: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  useRegex: boolean;
}

export interface CodeSearchData {
  baseDirectory: string;
  query: string;
  options: SearchOptions;
  /** What was found. That of the last search is there until the next has found something, or has ended */
  results: SearchResult[];
  /** Whether `results` is all there is to find: a search stops once it has found the most it may */
  isComplete: boolean;
  /** Why the last search ended before its end. One of the kind `search` can't be made, however often it is tried */
  failure: { kind: string; message: string } | null;
  /** The files whose lines are folded away */
  foldedPaths: string[];
}

export type CodeSearchEvent =
  /** Something was typed in the box, which is searched for once nothing more is */
  | { type: 'search.TYPE'; query: string }
  /** Searches at once: for what is in the box, or for a text from elsewhere, which is in the box then */
  | { type: 'search.START'; query?: string }
  | { type: 'search.UPDATE_OPTIONS'; options: Partial<SearchOptions> }
  | { type: 'search.SET_FOLDED'; paths: string[] }
  | { type: 'search.DIRECTORY_CHANGED'; baseDirectory: string }
  | { type: 'CODE_STARTED'; baseDirectory: string };

/** How long nothing more is typed before a search begins, in milliseconds */
const TYPING_PAUSE = 300;

type CodeSearchShape = {
  data: CodeSearchData;
  states: {
    idle: {};
    /** What is to be searched for has changed, and may change more */
    due: { arms: { typed: 'single' } };
    searching: {
      /** Whether this search has found something. Until then what the one before it found is still there */
      data: { hasFound: boolean };
      calls: { searchFiles: 'single' };
    };
  };
};

const NOTHING_FOUND = { results: [], isComplete: true, failure: null, foldedPaths: [] } satisfies Partial<CodeSearchData>;

/** Searches in the folder for what is in the box. With nothing in it, or with no folder, there is nothing to search */
const search = ({ baseDirectory, query }: Pick<Read<CodeSearchData>, 'baseDirectory' | 'query'>, changed: Partial<CodeSearchData> = {}) =>
  baseDirectory && query
    ? { at: 'searching' as const, data: { ...changed, query, hasFound: false } }
    : { at: 'idle' as const, data: { ...changed, query, ...NOTHING_FOUND } };

/**
 * What was found is of the folder it was found in. Of the same one again, as when the window is back after it was cut off, it
 * stays, and a search that ended with that is made again
 */
function searchIn(baseDirectory: string, { baseDirectory: before, query, failure }: Read<CodeSearchData>) {
  if (baseDirectory !== before) return search({ baseDirectory, query }, { ...NOTHING_FOUND, baseDirectory });
  if (failure && failure.kind !== 'search') return search({ baseDirectory, query });
}

export const searchState = state<CodeSearchShape, CodeSearchEvent>()({
  initial: 'idle',
  data: {
    baseDirectory: '',
    query: '',
    options: { includePattern: '', excludePattern: '', caseSensitive: false, wholeWord: false, useRegex: false },
    ...NOTHING_FOUND,
  },
  on: {
    'search.TYPE': ({ query }, { data }) => (query ? { at: 'due', data: { query } } : search({ ...data, query })),
    'search.START': ({ query }, { data }) => search({ baseDirectory: data.baseDirectory, query: query ?? data.query }),
    'search.UPDATE_OPTIONS': ({ options }, { data }) => {
      const changed = { options: { ...data.options, ...options } };
      return data.query ? { at: 'due', data: changed } : { data: changed };
    },
    'search.SET_FOLDED': ({ paths }) => ({ data: { foldedPaths: paths } }),
    'search.DIRECTORY_CHANGED': ({ baseDirectory }, { data }) => searchIn(baseDirectory, data),
    CODE_STARTED: ({ baseDirectory }, { data }) => searchIn(baseDirectory, data),
  },
  states: {
    idle: {},
    due: {
      arms: ({ single }) => ({ typed: single({ after: TYPING_PAUSE, expired: ({ data }) => search(data) }) }),
      run: ({ arm }) => {
        arm('typed');
      },
    },
    // A search is under way for exactly as long as this state is: leaving it, or entering it again, stops the search on the backend
    searching: {
      data: { hasFound: given },
      calls: ({ single }) => ({
        searchFiles: single('code', 'searchFiles', {
          args: ({ baseDirectory, query, options }) => ({ folder: baseDirectory, query, ...options }),
          progress: (found, { data: { hasFound, results } }) => ({
            data: hasFound ? { results: [...results, ...found] } : { ...NOTHING_FOUND, results: found, hasFound: true },
          }),
          done: (outcome, { data: { hasFound } }) => ({
            at: 'idle',
            data: {
              ...(!hasFound && NOTHING_FOUND),
              isComplete: outcome.ok ? outcome.value.complete : true,
              failure: outcome.ok ? null : { kind: outcome.failure.kind, message: outcome.failure.message },
            },
          }),
        }),
      }),
      run: ({ call }) => {
        call('searchFiles');
      },
    },
  },
});
