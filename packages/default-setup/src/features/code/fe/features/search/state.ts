import { state } from '#generated/state.ts';
import type { SearchResult } from '#features/code/be/types.ts';

export interface CodeSearchData {
  baseDirectory: string;
  searchQuery: string;
  searchResults: SearchResult[];
  /** Whether `searchResults` is every match there is: a search stops once it has found the most it may */
  searchComplete: boolean;
  searchError: string | null;
  searchOptions: {
    includePattern: string;
    excludePattern: string;
    caseSensitive: boolean;
    wholeWord: boolean;
    useRegex: boolean;
  };
}

export type CodeSearchEvent =
  | { type: 'search.START'; query: string }
  | { type: 'search.CANCEL' }
  | { type: 'search.CLEAR' }
  | { type: 'search.UPDATE_OPTIONS'; options: Partial<CodeSearchData['searchOptions']> }
  | { type: 'search.CLEAR_ERROR' }
  | { type: 'search.DIRECTORY_CHANGED'; baseDirectory: string }
  | { type: 'CODE_STARTED'; baseDirectory: string };

type CodeSearchShape = {
  data: CodeSearchData;
  states: {
    idle: {};
    searching: {
      calls: {
        searchFiles: 'single';
      };
    };
  };
};

export const searchState = state<CodeSearchShape, CodeSearchEvent>()({
  initial: 'idle',
  data: {
    baseDirectory: '',
    searchQuery: '',
    searchResults: [],
    searchComplete: true,
    searchError: null,
    searchOptions: {
      includePattern: '',
      excludePattern: '',
      caseSensitive: false,
      wholeWord: false,
      useRegex: false,
    },
  },
  on: {
    // Entering `searching` again stops the search under way and starts this one. Without a folder there is nothing to
    // search, and the panel shows that in place of what was found
    'search.START': ({ query }, { data: { baseDirectory } }) => {
      const data = { searchQuery: query, searchError: null, searchResults: [], searchComplete: true };
      return baseDirectory ? { at: 'searching', data } : { data };
    },
    'search.CANCEL': (_event, { snapshot }) => (snapshot.at === 'searching' ? { at: 'idle' } : undefined),
    'search.CLEAR': (_event, { snapshot }) => {
      const data = { searchQuery: '', searchResults: [], searchComplete: true, searchError: null };
      return snapshot.at === 'searching' ? { at: 'idle', data } : { data };
    },
    'search.UPDATE_OPTIONS': ({ options }, { data }) => ({
      data: { searchOptions: { ...data.searchOptions, ...options } },
    }),
    'search.CLEAR_ERROR': () => ({ data: { searchError: null } }),
    'search.DIRECTORY_CHANGED': ({ baseDirectory }) => ({ data: { baseDirectory } }),
    CODE_STARTED: ({ baseDirectory }) => ({ data: { baseDirectory } }),
  },
  states: {
    idle: {},
    // A search is under way for exactly as long as this state is: leaving it stops the search on the backend
    searching: {
      calls: ({ single }) => ({
        searchFiles: single('code', 'searchFiles', {
          args: ({ baseDirectory, searchQuery, searchOptions }) => ({ folder: baseDirectory, query: searchQuery, ...searchOptions }),
          progress: (found, { data }) => ({ data: { searchResults: [...data.searchResults, ...found] } }),
          done: (outcome) => ({
            at: 'idle',
            data: {
              searchComplete: outcome.ok ? outcome.value.complete : true,
              searchError: outcome.ok ? null : outcome.failure.message,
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
