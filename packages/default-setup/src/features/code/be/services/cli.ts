import { featureSettings } from '#generated/settings.ts';

import { openGitRepository, type AppGitRepository } from '#features/code/be/services/app-git-repository.ts';
import { gitHubApiFor } from '#features/code/be/features/github.ts';
import type { GitStatusFile, GhPullRequest, GhPRComment, GhReviewThread } from '#features/code/be/types.ts';
import { claudeCode } from './claude-code/index.ts';
import type {
  QueryOptions,
  QueryHandle,
  AuthStatus,
  SessionInfo,
  SessionListOptions,
  SessionTranscriptEntry,
  SessionViewOptions,
} from './claude-code/index.ts';
import type { ExecOnceOptions, ExecOnceResult } from './claude-code/runner.ts';
import { claimTurn, hasTurn, holdsTurn, storeHandle, getHandle, releaseTurn, endTurn } from './claude-code/handle-store.ts';
import type { TurnClaim } from './claude-code/turn-slots.ts';
import { codexExec } from './codex/runner.ts';
import type { CodexExecOptions, CodexExecResult } from './codex/runner.ts';
import { testCli, isCliName } from '../utils/resolve-cli.ts';
import { realPathOf } from '../utils/real-path.ts';
import { userChangesSince } from './user-changes.ts';
import { configDir } from './claude-code/sessions.ts';
import { readSettings, writeSettings, type ClaudeSettings } from './claude-code/settings-file.ts';
import fs from 'fs';
import path from 'path';
import os from 'os';

/** Where a git operation runs: `cwd` names the folder whose repository it is for, and defaults to `workingFolder()` */
export interface GitFolderOptions {
  cwd?: string;
}

export interface CliServiceType {
  /** The folder work that names none runs in: the one last opened in the code panel, then the default one; nothing when neither is set */
  workingFolder(): string | undefined;
  git: {
    commit(message: string): Promise<void>;
    readStatus(): Promise<GitStatusFile[]>;
    readCurrentBranch(opts?: GitFolderOptions): Promise<string>;
    getWorkingDir(): string;
    /**
     * Return the unified diff for the working copy vs HEAD. Pass a list of
     * paths to restrict to specific files, absolute or as the repository names
     * them, from its top; omit to get all changes. Used by the agents' chats to
     * assemble a `diff` artifact of what a turn changed.
     */
    readDiff(paths?: string[], opts?: GitFolderOptions): Promise<string>;
    /**
     * A copy of the working tree, or of the files `paths` names, kept outside the repository: its id, for
     * `changedSince` and `restoreCheckpoint`, and the files too large to be kept, which it can say nothing of
     */
    checkpoint(opts?: GitFolderOptions & { paths?: string[] }): Promise<{ id: string; notKept: string[] }>;
    /** What differs now from a copy, each file with whether it was added, modified or deleted since; of `paths` alone when given */
    changedSince(
      id: string,
      opts?: GitFolderOptions & { paths?: string[] },
    ): Promise<{ path: string; change: 'added' | 'modified' | 'deleted' }[]>;
    /**
     * The patch from one copy to another, of the files `paths` names from the top of the checkout. It reads only the
     * copies: nothing of the repository's is refreshed or locked, and its configuration does not change the text
     */
    diffBetween(from: string, to: string, opts: GitFolderOptions & { paths: string[] }): Promise<string>;
    /** Puts the working tree back as a copy has it, removing what was made since; `paths` alone when given */
    restoreCheckpoint(id: string, opts?: GitFolderOptions & { paths?: string[] }): Promise<void>;
    /**
     * Files as the repository names them, from its top with `/` between: `paths` are absolute, or from the folder. One
     * outside the repository has no such name and is left out
     */
    pathsInRepository(paths: string[], opts?: GitFolderOptions): Promise<string[]>;
  };
  /** The files and folders the user changed through the app from a time (`Date.now()`) on, by their real paths */
  userChangesSince(time: number): string[];
  /** The pull requests of the repository the working directory's remote names on GitHub, with the app's sign-in */
  github: {
    /** `null` where there is none, and where GitHub could not be asked */
    findPRForBranch(branch?: string, opts?: GitFolderOptions): Promise<GhPullRequest | null>;
    getPRDetails(number: number, repo?: { owner: string; name: string }): Promise<GhPullRequest & { comments: GhPRComment[] }>;
    getReviewThreads(number: number, repo?: { owner: string; name: string }): Promise<GhReviewThread[]>;
  };
  /**
   * Claude Code wrapper. Highlights only — the full surface (sessions, mcp,
   * surfaces, skills, …) is available via `import { claudeCode } from
   * '#features/code/be/services/claude-code/index.ts'`.
   */
  /** Clear-cache resolve + exec test — same path as the Settings test button. */
  testCli(provider: string): Promise<{ success: true; resolvedPath: string } | { success: false; error: string }>;
  claudeCode: {
    query(opts: Omit<QueryOptions, 'cwd'> & { cwd?: string }): Promise<QueryHandle>;
    version(): Promise<string>;
    authStatus(): Promise<AuthStatus>;
    listSessions(opts?: SessionListOptions): Promise<SessionInfo[]>;
    /** List sessions across ALL project directories (not just the configured cwd). */
    listAllSessions(opts?: { limit?: number }): Promise<SessionInfo[]>;
    /**
     * Parse a session's JSONL transcript into an in-memory array of entries.
     * Used by `CC: Handle Rewind` to retroactively backfill `context.cliUuid`
     * on pre-existing user messages from Claude's own session file.
     * `cwd` defaults to the configured project directory.
     */
    viewSession(id: string, opts?: Omit<SessionViewOptions, 'cwd'> & { cwd?: string }): Promise<SessionTranscriptEntry[]>;
    /** Parse a JSONL file directly by path (bypasses cwd→bucket lookup). */
    viewSessionByFile(filePath: string, opts?: { limit?: number; offset?: number }): Promise<SessionTranscriptEntry[]>;
    getWorkingDir(): string;
    /** Takes a thread for a new turn, before anything of it is started; nothing when it has one, starting or running */
    claimTurn(threadId: string): TurnClaim | undefined;
    /** Whether a thread has a turn, starting or running */
    hasTurn(threadId: string): boolean;
    /** Whether a turn is still its thread's: false once it was released, or ended by someone else */
    holdsTurn(claim: TurnClaim): boolean;
    /**
     * Keeps a turn's query handle, so other actions can write control_responses. False when the turn was ended while
     * it was starting, and the handle with it.
     */
    storeHandle(claim: TurnClaim, handle: QueryHandle): boolean;
    /** The query handle of a thread's turn; nothing while the turn is starting, or when there is none */
    getHandle(threadId: string): QueryHandle | undefined;
    /** Gives a turn's thread back, the turn being over */
    releaseTurn(claim: TurnClaim): void;
    /** Ends a thread's turn, starting or running, and gives the thread back (pause, revert, summarize, thread delete) */
    endTurn(threadId: string): void;
    /**
     * Low-level one-shot CLI invocation. Used by `CC: Handle Revert` to run
     * `claude --resume <sid> --rewind-files <uuid>` for file-rewind on revert.
     * `cwd` defaults to the configured project directory.
     */
    exec(args: readonly string[], opts?: Omit<ExecOnceOptions, 'cwd'> & { cwd?: string }): Promise<ExecOnceResult>;
    /** The CLI's user-scope settings.json (~/.claude/settings.json): none when there is no file, refused when it can't be read as settings */
    readSettings(): Promise<ClaudeSettings>;
    /** Replaces the CLI's user-scope settings.json with these, whole */
    writeSettings(settings: ClaudeSettings): Promise<void>;
    /** List skill files from user (~/.claude/skills/) and project (.claude/skills/) dirs. */
    listSkills(): Promise<Array<{ name: string; scope: string; path: string }>>;
    /** List memory/CLAUDE.md files from known locations. */
    listMemoryFiles(): Promise<Array<{ name: string; scope: string; path: string }>>;
    /** Rename a Claude Code session by appending a metadata entry to its JSONL file. */
    renameSession(id: string, title: string, opts?: { cwd?: string }): Promise<void>;
    /** Check whether a session JSONL file exists under the given (or default) project directory. */
    sessionExists(id: string, opts?: { cwd?: string }): Promise<boolean>;
  };
  /** Codex CLI wrapper for one-shot tasks. */
  codex: {
    /**
     * Low-level one-shot CLI invocation via `codex exec`.
     * `cwd` defaults to the configured project directory.
     */
    exec(args: readonly string[], opts?: Omit<CodexExecOptions, 'cwd'> & { cwd?: string }): Promise<CodexExecResult>;
  };
}

function createCliService(): CliServiceType {
  function workingFolder(): string | undefined {
    const { baseDirectory, defaultBaseDirectory } = featureSettings.forFeature('code').get() ?? {};
    const folder = baseDirectory || defaultBaseDirectory;
    return folder ? fromHome(folder) : undefined;
  }

  function resolveCwd(): string {
    const cwd = workingFolder();
    if (!cwd) {
      throw new Error('No project directory configured. Open a directory in the Code panel first.');
    }
    return cwd;
  }

  /** A folder as a path, `~` standing for the user's own */
  function fromHome(folder: string): string {
    if (folder === '~') return os.homedir();
    return folder.startsWith('~/') ? path.join(os.homedir(), folder.slice(2)) : folder;
  }

  /** The folder an operation is for */
  function folderFor(opts?: GitFolderOptions): string {
    return opts?.cwd === undefined ? resolveCwd() : fromHome(opts.cwd);
  }

  /**
   * Opens a repository for one operation and closes it on exit so no lingering git reader leaks across calls or directory changes.
   * Opened where its folder really is: git answers for a folder inside a repository from there, whatever link led to it
   */
  async function withGitRepo<T>(run: (repo: AppGitRepository) => Promise<T>, folder?: string): Promise<T> {
    const repo = openGitRepository(await realPathOf(folderFor({ cwd: folder })));
    try {
      return await run(repo);
    } finally {
      await repo.close();
    }
  }

  /** The top of the checkout a folder is in, where it really is; nothing for a folder in none */
  async function repositoryTop(folder: string): Promise<string | undefined> {
    const directories = await withGitRepo((repo) => repo.resolveGitDirectories(), folder);
    return directories ? path.resolve(await realPathOf(folder), directories.prefix.replace(/[^/]+/g, '..')) : undefined;
  }

  /**
   * A file as it is named from a folder, `/` between; nothing for one outside it. By where the file really is: a folder
   * reached through a link is spelled one way by the user and another by what works in it
   */
  async function nameFrom(top: string, file: string): Promise<string | undefined> {
    const name = path.relative(top, await realPathOf(file));
    return name === '..' || name.startsWith(`..${path.sep}`) || path.isAbsolute(name) ? undefined : name.split(path.sep).join('/');
  }

  return {
    workingFolder,
    userChangesSince,
    testCli(provider: string) {
      if (!isCliName(provider)) {
        return Promise.resolve({ success: false as const, error: `Unknown CLI provider: ${provider}` });
      }
      const storedPath = featureSettings.forFeature('code').get().cliPaths[provider];
      return testCli(provider, storedPath);
    },
    git: {
      async commit(message: string): Promise<void> {
        await withGitRepo((repo) => repo.commit(message));
      },
      async readStatus(): Promise<GitStatusFile[]> {
        return withGitRepo((repo) => repo.readStatus());
      },
      async readCurrentBranch(opts): Promise<string> {
        return withGitRepo((repo) => repo.readCurrentBranch(), opts?.cwd);
      },
      getWorkingDir(): string {
        return resolveCwd();
      },
      async readDiff(paths?: string[], opts?: GitFolderOptions): Promise<string> {
        if (!paths || paths.length === 0) return withGitRepo((repo) => repo.readDiff(), opts?.cwd);
        const folder = folderFor(opts);
        const top = await repositoryTop(folder);
        if (top === undefined) return withGitRepo((repo) => repo.readDiffs(paths), folder);
        // Read from the top, where a name from it is a path too
        const named = await Promise.all(paths.map(async (file) => (path.isAbsolute(file) && (await nameFrom(top, file))) || file));
        return withGitRepo((repo) => repo.readDiffs(named), top);
      },
      async checkpoint(opts) {
        return withGitRepo((repo) => repo.checkpoint(opts?.paths), opts?.cwd);
      },
      async changedSince(id, opts) {
        return withGitRepo((repo) => repo.changedSince(id, opts?.paths), opts?.cwd);
      },
      async diffBetween(from, to, opts) {
        return withGitRepo((repo) => repo.diffBetween(from, to, opts.paths), opts.cwd);
      },
      async restoreCheckpoint(id, opts): Promise<void> {
        await withGitRepo((repo) => repo.restoreCheckpoint(id, opts?.paths), opts?.cwd);
      },
      async pathsInRepository(paths, opts) {
        const folder = folderFor(opts);
        const top = await repositoryTop(folder);
        if (top === undefined) return [];
        return (await Promise.all(paths.map((file) => nameFrom(top, path.resolve(folder, file))))).filter((name) => name !== undefined);
      },
    },
    github: {
      async findPRForBranch(branch?: string, opts?: GitFolderOptions): Promise<GhPullRequest | null> {
        try {
          const { api, branchName } = await withGitRepo(
            async (repository) => ({
              branchName: branch || (await repository.readCurrentBranch()),
              api: await gitHubApiFor(repository),
            }),
            opts?.cwd,
          );
          return await api.findPRForBranch(branchName);
        } catch {
          return null;
        }
      },
      async getPRDetails(number: number, repo?: { owner: string; name: string }): Promise<GhPullRequest & { comments: GhPRComment[] }> {
        const api = await withGitRepo((repository) => gitHubApiFor(repository, repo));
        return api.getPRDetails(number);
      },
      async getReviewThreads(number: number, repo?: { owner: string; name: string }): Promise<GhReviewThread[]> {
        const api = await withGitRepo((repository) => gitHubApiFor(repository, repo));
        return api.getReviewThreads(number);
      },
    },
    claudeCode: {
      query(opts) {
        const cwd = opts.cwd ?? resolveCwd();
        // Default replayUserMessages=true so the CLI emits post-persistence
        // user replay events (SDKUserMessageReplay) carrying the canonical
        // `uuid`. Without this flag, only the input-echo user event is
        // emitted — which has no uuid — and stream-consumer's live
        // `context.cliUuid` write for user messages never fires. Gated
        // in Claude at src/main.tsx:1944-1950 (cliArgs.replayUserMessages
        // || UDS_INBOX feature). Callers can still override by passing
        // `replayUserMessages: false` explicitly (spread order honors it).
        return claudeCode.query({ replayUserMessages: true, ...opts, cwd });
      },
      version() {
        return claudeCode.system.version();
      },
      authStatus() {
        return claudeCode.auth.status();
      },
      listSessions(opts) {
        const cwd = opts?.cwd ?? resolveCwd();
        return claudeCode.sessions.list({ ...opts, cwd });
      },
      listAllSessions(opts) {
        return claudeCode.sessions.listAll(opts);
      },
      viewSession(id, opts) {
        const cwd = opts?.cwd ?? resolveCwd();
        return claudeCode.sessions.view(id, { ...opts, cwd });
      },
      viewSessionByFile(filePath, opts) {
        return claudeCode.sessions.viewByFile(filePath, opts);
      },
      getWorkingDir() {
        return resolveCwd();
      },
      claimTurn,
      hasTurn,
      holdsTurn,
      storeHandle,
      getHandle,
      releaseTurn,
      endTurn,
      exec(args, opts) {
        const cwd = opts?.cwd ?? resolveCwd();
        return claudeCode.exec(args, { ...opts, cwd });
      },
      readSettings,
      writeSettings,
      async listSkills() {
        const results: Array<{ name: string; scope: string; path: string }> = [];
        const dirs = [
          { dir: path.join(configDir(), 'skills'), scope: 'user' },
          { dir: path.join(resolveCwd(), '.claude', 'skills'), scope: 'project' },
        ];
        for (const { dir, scope } of dirs) {
          try {
            const entries = await fs.promises.readdir(dir, { withFileTypes: true });
            for (const entry of entries) {
              if (entry.isFile() && entry.name.endsWith('.md')) {
                results.push({
                  name: entry.name.replace(/\.md$/, ''),
                  scope,
                  path: path.join(dir, entry.name),
                });
              }
            }
          } catch {
            /* dir doesn't exist */
          }
        }
        return results;
      },
      async listMemoryFiles() {
        const cwd = resolveCwd();
        const results: Array<{ name: string; scope: string; path: string }> = [];
        const candidates = [
          { filePath: path.join(os.homedir(), '.claude', 'CLAUDE.md'), name: 'CLAUDE.md', scope: 'user' },
          { filePath: path.join(cwd, 'CLAUDE.md'), name: 'CLAUDE.md', scope: 'project' },
          { filePath: path.join(cwd, 'CLAUDE.local.md'), name: 'CLAUDE.local.md', scope: 'local' },
        ];
        for (const { filePath, name, scope } of candidates) {
          try {
            await fs.promises.access(filePath);
            results.push({ name, scope, path: filePath });
          } catch {
            /* doesn't exist */
          }
        }
        // Scan rules directories
        const rulesDirs = [
          { dir: path.join(os.homedir(), '.claude', 'rules'), scope: 'user' },
          { dir: path.join(cwd, '.claude', 'rules'), scope: 'project' },
        ];
        for (const { dir, scope } of rulesDirs) {
          try {
            const entries = await fs.promises.readdir(dir, { withFileTypes: true });
            for (const entry of entries) {
              if (entry.isFile() && entry.name.endsWith('.md')) {
                results.push({
                  name: `rules/${entry.name}`,
                  scope,
                  path: path.join(dir, entry.name),
                });
              }
            }
          } catch {
            /* dir doesn't exist */
          }
        }
        return results;
      },
      async renameSession(id, title, opts) {
        const cwd = opts?.cwd ?? resolveCwd();
        await claudeCode.sessions._experimental_rename(id, title, { cwd });
      },
      async sessionExists(id, opts) {
        const cwd = opts?.cwd ?? resolveCwd();
        const info = await claudeCode.sessions.find(id, { cwd });
        return info !== null;
      },
    },
    codex: {
      exec(args, opts) {
        const cwd = opts?.cwd ?? resolveCwd();
        return codexExec(args, { ...opts, cwd });
      },
    },
  };
}

export const cliService = createCliService();
