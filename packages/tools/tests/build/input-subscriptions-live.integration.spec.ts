import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { createFileWatches, createInputSubscriptions, type InputSubscription } from '../../src/build/input-subscriptions.ts';

const SAVES = 300;
const SAVES_PER_PASS = 10;
const OTHER_WATCHES = 27;

let temporary: string | undefined;
afterEach(() => {
  if (temporary) fs.rmSync(temporary, { recursive: true, force: true });
  temporary = undefined;
});

const yieldToEvents = () => new Promise((resolve) => setImmediate(resolve));

// What this guards exists only where libuv serves every directory watch in a process from one FSEvents stream, so on
// Linux it would show nothing.
it.runIf(process.platform === 'darwin')('sees every save while watcher passes hold the same set', async () => {
  temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-input-subscriptions-')));
  const watched = path.join(temporary, 'watched');
  fs.mkdirSync(watched);
  const others = Array.from({ length: OTHER_WATCHES }, (_, index) => {
    const directory = path.join(temporary!, `other-${index}`);
    fs.mkdirSync(directory);
    return directory;
  });

  const seen = new Set<string>();
  let onEvent = () => {};
  const subscriptions: InputSubscription[] = [
    {
      key: 'watched',
      path: watched,
      recursive: true,
      receive(_event, file) {
        if (file) seen.add(path.basename(file));
        onEvent();
      },
    },
    ...others.map((directory): InputSubscription => ({ key: directory, path: directory, recursive: false, receive() {} })),
  ];
  const held = createInputSubscriptions((directory, error) => new Error(`Cannot watch ${directory}`, { cause: error }));
  try {
    held.hold(subscriptions);
    // A stream is live once it has delivered something, and a save before that proves nothing
    let attempt = 0;
    const live = new Promise<void>((resolve) => {
      onEvent = () => {
        if ([...seen].some((file) => file.startsWith('live-'))) resolve();
      };
    });
    const proving = setInterval(() => fs.writeFileSync(path.join(watched, `live-${attempt++}`), ''), 200);
    try {
      await live;
    } finally {
      clearInterval(proving);
    }

    const names = Array.from({ length: SAVES }, (_, index) => `save-${index}`);
    const allSeen = new Promise<void>((resolve) => {
      onEvent = () => {
        if (names.every((name) => seen.has(name))) resolve();
      };
    });
    for (const [index, name] of names.entries()) {
      if (index % SAVES_PER_PASS === 0) expect(held.hold(subscriptions)).toBe(false);
      fs.writeFileSync(path.join(watched, name), '');
      await yieldToEvents();
    }
    await allSeen.catch(() => {});
    expect(names.filter((name) => !seen.has(name))).toEqual([]);
  } finally {
    held.close();
  }
});

// kqueue arms a watch on the poll after it opens or fires; an async read resolves on that poll
const pollOnce = (file: string) => fs.promises.stat(file);

// By kqueue on macOS, by inotify on Linux. Windows needs no such watch and has none
it.skipIf(process.platform === 'win32')('a file watch sees every save of a file, and that it is gone', async () => {
  temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-file-watches-')));
  const file = path.join(temporary, 'source.ts');
  fs.writeFileSync(file, 'first');
  let heard = () => {};
  const watches = createFileWatches((message) => {
    throw new Error(message);
  });
  const hold = () => watches.hold([{ file, receive: () => heard() }]);
  /** Waits until the watch is armed, and then for its report of `change` */
  const reports = async (change: () => void) => {
    await pollOnce(file);
    await pollOnce(file);
    const report = new Promise<void>((resolve) => {
      heard = resolve;
    });
    change();
    await report;
  };
  try {
    hold();
    await reports(() => fs.writeFileSync(file, 'written over'));
    await reports(() => {
      fs.writeFileSync(`${file}.tmp`, 'replaced');
      fs.renameSync(`${file}.tmp`, file);
    });
    // As each pass does, which has a watch opened on the file that is there now
    hold();
    await reports(() => fs.writeFileSync(file, 'written over again'));
    await reports(() => {
      fs.rmSync(file);
      fs.writeFileSync(file, 'deleted and written anew');
    });
    hold();
    await reports(() => fs.rmSync(file));
  } finally {
    watches.close();
  }
});

it.runIf(process.platform === 'darwin')('a directory watch sees every save while file watches open and close', async () => {
  temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-file-watches-')));
  const watched = path.join(temporary, 'watched');
  const filesDirectory = path.join(temporary, 'files');
  fs.mkdirSync(watched);
  fs.mkdirSync(filesDirectory);
  const files = Array.from({ length: 200 }, (_, index) => {
    const file = path.join(filesDirectory, `file-${index}.ts`);
    fs.writeFileSync(file, '');
    return { file, receive() {} };
  });
  const seen = new Set<string>();
  let onEvent = () => {};
  const directory = createInputSubscriptions((watchedPath, error) => new Error(`Cannot watch ${watchedPath}`, { cause: error }));
  const watches = createFileWatches((message) => {
    throw new Error(message);
  });
  try {
    directory.hold([
      {
        key: 'watched',
        path: watched,
        recursive: true,
        receive(_event, file) {
          if (file) seen.add(path.basename(file));
          onEvent();
        },
      },
    ]);
    let attempt = 0;
    const live = new Promise<void>((resolve) => {
      onEvent = () => {
        if ([...seen].some((file) => file.startsWith('live-'))) resolve();
      };
    });
    const proving = setInterval(() => fs.writeFileSync(path.join(watched, `live-${attempt++}`), ''), 200);
    try {
      await live;
    } finally {
      clearInterval(proving);
    }

    const names = Array.from({ length: SAVES }, (_, index) => `save-${index}`);
    const allSeen = new Promise<void>((resolve) => {
      onEvent = () => {
        if (names.every((name) => seen.has(name))) resolve();
      };
    });
    for (const [index, name] of names.entries()) {
      if (index % SAVES_PER_PASS === 0) watches.hold(index % (2 * SAVES_PER_PASS) === 0 ? [] : files);
      fs.writeFileSync(path.join(watched, name), '');
      await yieldToEvents();
    }
    await allSeen;
    expect(names.filter((name) => !seen.has(name))).toEqual([]);
  } finally {
    watches.close();
    directory.close();
  }
});
