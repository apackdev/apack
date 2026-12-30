// What was typed in the app's windows and isn't saved. Each window says so as it changes, and it is on disk from then on:
// nothing has to be asked or waited for when the app ends, and a crash or a power cut loses no more than the last moment.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { writePrivateFileMeanwhile } from '@apackdev/host/private-file';
import { _appDataPaths } from '@apackdev/sdk/utils';
import { errorMessage, isPlainObject } from '@apackdev/sdk/utils/pure';
import { getAppEnvironment } from '../app-environment.ts';
import { onAsk, tellWindow } from '../ipc.ts';

/** What the main window is called. A popout is called by the ref of the surface it shows */
const MAIN = 'main';

/** One draft, as its file holds it. Two windows may each have one of the same thing, so a window has its own */
interface Kept {
  window: string;
  name: string;
  draft: unknown;
}

/** Hands each window what was typed in it before, and keeps what is typed from then on */
export function keepDrafts(): void {
  const folder = _appDataPaths(getAppEnvironment().userDataDir).drafts;
  /** What each open window is called */
  const open = new Map<BrowserWindow, string>();
  /** What the windows still hold of the data that was erased goes with them: the app restarts */
  let isErased = false;

  /** What a popout leaves waits for it to open again, or for the next start of the main window, which tells the person so */
  const hasClosed = (window: BrowserWindow, surface: string) => {
    open.delete(window);
    if (surface === MAIN || !readAll(folder).some((kept) => kept.window === surface)) return;
    for (const [other, name] of open) if (name === MAIN) tellWindow(other, 'drafts:left', surface);
  };

  onAsk('drafts:read', (window, surface = MAIN) => {
    if (!open.has(window)) window.once('closed', () => hasClosed(window, surface));
    open.set(window, surface);
    if (surface === MAIN) takeOver(folder, new Set(open.values()));
    return readAll(folder)
      .filter((kept) => kept.window === surface)
      .map(({ name, draft }) => [name, draft] as const);
  });

  onAsk('drafts:erase', () => {
    isErased = true;
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });

  onAsk('drafts:keep', async (window, name, draft) => {
    if (isErased) return;
    const from = open.get(window);
    if (from === undefined) throw new Error('A window reads its drafts before it keeps any');
    if (draft === undefined) letGo(folder, { window: from, name });
    else await write(folder, { window: from, name, draft });
  });
}

/**
 * Gives the main window what was typed in popouts that aren't open any more, since none opens with the app. Where it has
 * one of the same thing, the popout's waits for the popout
 */
function takeOver(folder: string, open: ReadonlySet<string>): void {
  const all = readAll(folder);
  const names = new Set(all.filter(({ window }) => window === MAIN).map(({ name }) => name));
  for (const kept of all) {
    if (open.has(kept.window) || names.has(kept.name)) continue;
    names.add(kept.name);
    void write(folder, { ...kept, window: MAIN }).then(
      () => letGo(folder, kept),
      (error: unknown) => console.warn(`[drafts] What was typed in ${kept.window} stays there:`, error),
    );
  }
}

const fileOf = (folder: string, { window, name }: Pick<Kept, 'window' | 'name'>) =>
  join(folder, `${createHash('sha256').update(`${window}\n${name}`).digest('hex').slice(0, 32)}.json`);

const write = (folder: string, kept: Kept) => writePrivateFileMeanwhile(fileOf(folder, kept), JSON.stringify(kept));
const letGo = (folder: string, kept: Pick<Kept, 'window' | 'name'>) => fs.rmSync(fileOf(folder, kept), { force: true });

function readAll(folder: string): Kept[] {
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).flatMap((file) => {
    try {
      // A write that was cut off left it
      if (file.endsWith('.tmp')) fs.rmSync(join(folder, file), { force: true });
      if (!file.endsWith('.json')) return [];
      const kept: unknown = JSON.parse(fs.readFileSync(join(folder, file), 'utf8'));
      if (!isPlainObject(kept) || typeof kept.window !== 'string' || typeof kept.name !== 'string') throw new SyntaxError();
      return [kept as unknown as Kept];
    } catch (error) {
      // What the parser says of it quotes what the person typed, which has no place in a log
      console.warn(`[drafts] ${file} can't be read: ${error instanceof SyntaxError ? 'it holds no draft' : errorMessage(error)}`);
      return [];
    }
  });
}
