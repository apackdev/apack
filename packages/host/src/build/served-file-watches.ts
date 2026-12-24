/**
 * Watches over the files a dev server has served, so that every save of one reaches the window.
 *
 * Vite learns of saves from a watcher of its own (chokidar), which loses some:
 * - **On macOS** it hears of them through FSEvents, whose events come hours late or never at times, for every process at once
 *   (docs/issues/ISSUE-dev-loop-file-watching.md). A watch on a single file doesn't go that way: the kernel tells this
 *   process itself (kqueue). chokidar can be set to use such watches (`useFsEvents: false`), but the version in Vite then
 *   loses a file once a save replaces it, which is how git, agents and some editors save: it goes on watching the file that
 *   is gone.
 * - **On Linux** it watches a file outside the server's root by itself, as those of other packages and packs are. That watch
 *   ends when a save deletes the file, and chokidar opens another only if the new file has another inode number. One written
 *   right after the old was deleted may well get the same.
 * - Of two saves within 50 ms it tells of the first alone, on every system.
 *
 * So Vite's own watcher stays as it is, and is what notices new files and folders. Beside it, **a watch's event only asks
 * for a look, and what the file is says whether it was saved, or is gone**. A save that both of them report reaches the
 * window once.
 */
import * as fs from 'node:fs';
import { createFolderWatches } from './folder-watches.ts';

/** What a save changes of a file: which file it is when the save replaces it, its time and size when it is written over */
type Identity = Pick<fs.Stats, 'ino' | 'mtimeMs' | 'size'>;

const identityOf = (file: string): Identity | undefined => fs.statSync(file, { throwIfNoEntry: false });

const isSame = (one: Identity | undefined, other: Identity | undefined): boolean =>
  one?.ino === other?.ino && one?.mtimeMs === other?.mtimeMs && one?.size === other?.size;

/** The part of Vite's dev server this uses, so Vite doesn't have to be a dependency of this package */
interface DevServer {
  readonly environments: { readonly client: { readonly moduleGraph: { readonly fileToModulesMap: ReadonlyMap<string, unknown> } } };
  readonly watcher: { emit(event: 'change' | 'unlink', file: string): unknown };
  readonly middlewares: {
    use(handler: (request: unknown, response: { once(event: 'finish', listener: () => void): unknown }, next: () => void) => void): unknown;
  };
  readonly config: { readonly logger: { warn(message: string): void } };
}

/** What has a file looked at whenever something happens to it */
interface Watches {
  /** Sees to that from now on, on macOS for as long as the file is there */
  hold(file: string): void;
  /** Whether that is seen to, as far as is known without looking */
  holds(file: string): boolean;
  close(): void;
}

type CreateWatches = (look: (file: string) => void, refused: (error: unknown) => void) => Watches;

/**
 * A watch on each file, for macOS. It stays with the file it was opened on, so one that was replaced gets another, which its
 * inode number tells: none is given out twice there. A file that is gone has none.
 */
const createFileWatches: CreateWatches = (look, refused) => {
  const open = new Map<string, { readonly watch: fs.FSWatcher; readonly ino: number }>();

  /**
   * Has a file looked at once the event loop has polled. That is what arms a watch that has just opened or just reported, so
   * a save before it has no event and is seen by this look, and one after it has its own.
   */
  const lookOncePolled = (file: string): void =>
    void fs.promises.stat(file).then(
      () => look(file),
      () => look(file),
    );

  return {
    hold(file) {
      const held = open.get(file);
      const ino = identityOf(file)?.ino;
      if (held && held.ino === ino) return;
      held?.watch.close();
      open.delete(file);
      if (ino === undefined) return;
      try {
        const watch = fs.watch(file, { persistent: false }, () => lookOncePolled(file));
        watch.on('error', refused);
        open.set(file, { watch, ino });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') refused(error);
        return;
      }
      lookOncePolled(file);
    },
    holds: (file) => open.has(file),
    close() {
      for (const { watch } of open.values()) watch.close();
      open.clear();
    },
  };
};

const WATCHES: Partial<Record<NodeJS.Platform, CreateWatches>> = { darwin: createFileWatches, linux: createFolderWatches };

function watchServedFiles(server: DevServer, createWatches: CreateWatches) {
  /** What each file was when the window was last given it or told of it: nothing once it was told that the file is gone */
  const told = new Map<string, Identity | undefined>();
  const watches = createWatches(look, refuse);
  let refused = false;

  function look(file: string): void {
    if (!told.has(file)) return;
    // Before the file is read, so a save is either in what is read or has an event of its own
    watches.hold(file);
    if (refused) return;
    const now = identityOf(file);
    const last = told.get(file);
    if (now) {
      if (!isSame(now, last)) server.watcher.emit('change', file);
    } else if (last) {
      // Vite's own watcher says nothing of it when it has lost the file. A save that deletes a file and writes it anew is
      // told as two if this look falls in between. On macOS it may be that nothing says then that the file is back: the
      // window, told that it is gone, asks for it again, and that has it looked at, or else the next time it asks
      told.set(file, undefined);
      server.watcher.emit('unlink', file);
    }
  }

  /** Too many open files, say. The window is still told what Vite's own watcher reports */
  function refuse(error: unknown): void {
    refused = true;
    close();
    server.config.logger.warn(
      `Stopped watching the files that were served (${String(error)}); a save that Vite's own watcher loses is lost`,
    );
  }

  function close(): void {
    watches.close();
    told.clear();
  }

  function follow(file: string): void {
    if (told.has(file)) {
      if (!watches.holds(file)) look(file);
      return;
    }
    // As Vite's own watcher leaves out what is installed. An id with a null character names no file
    if (refused || file.includes('\0') || file.includes('/node_modules/')) return;
    const now = identityOf(file);
    if (!now) return;
    told.set(file, now);
    look(file);
  }

  return {
    follow,
    followAll: () => {
      for (const file of server.environments.client.moduleGraph.fileToModulesMap.keys()) follow(file);
    },
    /** Whether a reported save is one the window hasn't been told of. It is told of it now */
    isNews: (file: string): boolean => {
      if (!told.has(file)) return true;
      const now = identityOf(file);
      if (isSame(now, told.get(file))) return false;
      told.set(file, now);
      return true;
    },
    /** The window is told that a file is gone, so it has to be told once it is back, whatever the file is then */
    noteGone: (file: string): void => {
      if (told.has(file)) told.set(file, undefined);
    },
    close,
  };
}

interface HookContext {
  readonly environment: object;
}

/**
 * The Vite plugin, for a server that serves source. On Windows it does nothing: a watch on a file is one on its folder there,
 * so Vite's own goes on when the file is replaced.
 */
export function servedFileWatchesPlugin(platform: NodeJS.Platform = process.platform) {
  /** By the client environment of the server they are for: one that restarts makes the next before it closes */
  const watches = new WeakMap<object, ReturnType<typeof watchServedFiles>>();
  return {
    name: 'apack:served-file-watches',
    configureServer(server: DevServer): void {
      const createWatches = WATCHES[platform];
      if (!createWatches) return;
      const served = watchServedFiles(server, createWatches);
      watches.set(server.environments.client, served);
      // What a stylesheet is made from, which no window may have loaded, is known once the stylesheet was sent
      server.middlewares.use((_request, response, next) => {
        response.once('finish', served.followAll);
        next();
      });
    },
    load: {
      order: 'pre' as const,
      // Before Vite reads the file, so a save after that is told from what was read
      handler(this: HookContext, id: string): void {
        watches.get(this.environment)?.follow(id.replace(/[?#].*$/, ''));
      },
    },
    hotUpdate: {
      order: 'pre' as const,
      handler(this: HookContext, { type, file }: { readonly type: string; readonly file: string }): never[] | undefined {
        const served = watches.get(this.environment);
        if (type === 'delete') served?.noteGone(file);
        return type === 'update' && served?.isNews(file) === false ? [] : undefined;
      },
    },
    closeBundle(this: HookContext): void {
      watches.get(this.environment)?.close();
    },
  };
}
