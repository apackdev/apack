// What source control's system is told. What it tells is the Code surface's to hear (`SourceControlNews`), and what is
// asked of a repository is a command (`commands.ts`).

/** Each that names a folder is for the one the Code surface shows: told of another, which it showed before, the system does nothing */
export type IncomingSourceControlEvents =
  /** The folder the Code surface shows, `null` for none. Its repository is the one watched from here on */
  | { type: 'FOLDER_SHOWN'; directory: string | null }
  /**
   * Something may have changed on disk that no file event reported: a terminal's command finished or an agent's turn
   * ended, or, `byWindow`, a window gained focus
   */
  | { type: 'CHECK'; byWindow: boolean }
  /** A write was made in the repository, which is announced once the writes that arrive together have */
  | { type: 'WRITTEN'; directory: string }
  /** A window asked for the status, so somebody is looking: what was put off while nobody was is checked now */
  | { type: 'STATUS_ASKED'; directory: string }
  /** What the remote has is worth knowing now: it is fetched, if the settings ask for that and a fetch is due */
  | { type: 'FETCH_IF_DUE'; directory: string }
  /** What the remote has changed, by what was done to a pull request there: it is fetched, whatever the settings ask for */
  | { type: 'FETCH'; directory: string }
  /** The Code feature's settings changed, which are source control's too: when to fetch, and whether git's commands are logged */
  | { type: 'SETTINGS_CHANGED' };

export type Contract = {
  incoming: IncomingSourceControlEvents;
  outgoing: never;
};
