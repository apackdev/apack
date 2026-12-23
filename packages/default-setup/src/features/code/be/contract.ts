// The code system's contract. It imports no machine: `#generated/state` takes it from here, and the type of every machine is
// worked out from that.
import type { CodeConnectedData } from './types.ts';

export type IncomingCodeEvents =
  | { type: 'SET_BASE_DIRECTORY'; path: string; fromUserNavigation?: boolean; fromPicker?: boolean }
  /** Works in a repository under the folder the user opened: it becomes the base directory, and that folder is still what the repository picker lists */
  | { type: 'SELECT_REPOSITORY'; path: string }
  /** Settings → Providers: resolve a CLI and store where it was found, in this feature's own settings */
  | { type: 'TEST_CLI_PROVIDER'; provider: string }
  /**
   * Something may have changed on disk that no file event reported: a terminal command finished, an agent's turn
   * ended, or, `by` one, a window gained focus. The repository and the open files are read again, and what differs is
   * announced as it would have been
   */
  | { type: 'CHECK_FOR_EXTERNAL_CHANGES'; by?: 'window' };

export type OutgoingCodeEvents =
  /**
   * The code surface's directory moved, for every window, which all show the one directory: each asks again for what
   * it starts from and for what its panels show. News, with no listing on it.
   */
  | { type: 'BASE_DIRECTORY_CHANGED'; baseDirectory: string }
  /** What testing a CLI found, for the Settings view that asked (the host declares its surface takes it) */
  | { type: 'CLI_TEST_RESULT'; provider: string; success: boolean; error?: string; resolvedPath?: string };

export type Contract = {
  incoming: IncomingCodeEvents;
  outgoing: OutgoingCodeEvents;
  asks: {
    /** What a window's code surface starts from: the directory and the settings. Its panels ask for what they show */
    GET_CODE_START: { answer: CodeConnectedData };
  };
};
