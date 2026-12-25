// The explorer's panel as a window has it: over the states of the Code surface, which read a folder whose files a case
// names. What is on it is found as a person finds it, by the names of its rows and buttons.
import { onTestFinished, vi } from 'vitest';
import type { AppProject } from '@apackdev/sdk';
import { fakePrompts, fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import { provide } from '#generated/fe.ts';
import type { FileInfo } from '#features/code/be/types.ts';
import ExplorerPanel from '#features/code/fe/features/explorer/ExplorerPanel.vue';
import type { CodeExplorerData } from '#features/code/fe/features/explorer/state.ts';
import { mount, unmountAll } from '../../../../../../_support/page.ts';
import { click } from '../../../../../../_support/pointer.ts';
import { startCode } from '../../../_support/code-surface.ts';
import { quietShell } from '../../../_support/shell.ts';

export const FOLDER = '/work';

/** What is in a folder, folders first, when these are the files, each by its path in `FOLDER`: one that ends in `/` is a folder */
function filesIn(folder: string, files: readonly string[]): FileInfo[] {
  const under = files.flatMap((file) => (`${FOLDER}/${file}`.startsWith(`${folder}/`) ? `${FOLDER}/${file}`.slice(folder.length + 1) : []));
  const named = (type: FileInfo['type'], of: string[]) =>
    [...new Set(of)]
      .filter(Boolean)
      .toSorted()
      .map((name) => ({ name, path: `${folder}/${name}`, type }));
  return [
    ...named(
      'directory',
      under.filter((path) => path.includes('/')).map((path) => path.split('/')[0]!),
    ),
    ...named(
      'file',
      under.filter((path) => !path.includes('/')),
    ),
  ];
}

interface Given {
  /** The files on disk. Left out, none of them has been read yet */
  files?: readonly string[];
  projects?: AppProject[];
  /** Settings of Code's */
  settings?: Record<string, unknown>;
  /** What the person says to every question */
  confirm?: boolean;
}

/** Draws the panel over a folder, for the test that calls it */
export async function openExplorer({ files, projects = [], settings: code = {}, confirm }: Given = {}) {
  const prompts = fakePrompts({ confirm });
  const settings = fakeSettings({ app: { projects }, features: { 'default-setup/code': code } });
  /** What was asked of the system: its clipboard, its file manager and its dialog for a folder, and its programs for a file */
  const system = {
    clipboard: { writeText: vi.fn<(text: string) => Promise<boolean>>(async () => true) },
    shell: {
      showItemInFolder: vi.fn<(path: string) => Promise<void>>(async () => {}),
      openPath: vi.fn<(path: string) => Promise<void>>(async () => {}),
    },
    fileUtils: {
      getPathForFile: (file: File) => (file.name === 'a picture from a page' ? '' : `/outside/${file.name}`),
      selectDirectory: vi.fn<() => Promise<string | null>>(async () => null),
    },
  };
  const toShell: string[] = [];
  vi.stubGlobal('electronAPI', system);
  startFeTestRuntime({
    prompts,
    settings,
    stateSystem: { ...(quietShell() as object), send: (_: unknown, event: { type: string }) => toShell.push(event.type) } as never,
  });
  // jsdom lays nothing out, and so scrolls nothing
  const scrolledTo: (string | undefined)[] = [];
  Element.prototype.scrollIntoView = function (this: HTMLElement) {
    scrolledTo.push(nameOf(this));
  };
  localStorage.clear();
  const h = await startCode({ baseDirectory: FOLDER });
  onTestFinished(() => {
    unmountAll();
    h.stop();
    stopFeTestRuntime();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  const waitedFor = () => h.asksOf('listFolder').filter(({ stopped, ended }) => !stopped && !ended);
  const panel = {
    ...h,
    prompts,
    settings,
    system,
    /** What the window's shell was asked, by the names of the events */
    toShell,
    /** The rows that were brought into view, in their order */
    scrolledTo,
    data: () => (h.child('explorer') as { data: CodeExplorerData }).data,
    codeData: h.data,
    /** The folders that are read just now */
    reading: () => waitedFor().map(({ event }) => event.path),
    /** Has all that is read, and what is read for that, be what is there when these are the files */
    read: async (now: readonly string[]) => {
      for (let waiting = waitedFor(); waiting.length > 0; waiting = waitedFor()) {
        for (const ask of waiting) await ask.answer(filesIn(ask.event.path as string, now));
        await settle();
      }
    },
    refuse: async (ask: string, message: string, code = 'PERMISSION_DENIED') => {
      await h.latestAsk(ask).refuse(message, { kind: 'file', code });
      await settle();
    },
    answer: async (ask: string, value?: unknown) => {
      await h.latestAsk(ask).answer(value);
      await settle();
    },
    show: () => mount(ExplorerPanel, {}, (app) => provide(app, h.sys)),
  };
  if (files) await panel.read(files);
  await panel.show();
  if (files) await panel.read(files);
  return panel;
}

export type Explorer = Awaited<ReturnType<typeof openExplorer>>;

export const tree = () => byRole('tree', 'Files');
const rows = () => [...tree().querySelectorAll<HTMLElement>('[role="treeitem"]')];
const nameOf = (row: HTMLElement) => row.querySelector('.truncate')?.textContent?.trim();
/** The names in the tree, each as deep as it stands: `src`, `  a.ts` */
export const names = () => rows().map((row) => `${'  '.repeat(Number(row.getAttribute('aria-level')) - 1)}${nameOf(row)}`);
export const selected = () => rows().flatMap((row) => (row.getAttribute('aria-selected') === 'true' ? nameOf(row) : []));

export function rowOf(name: string): HTMLElement {
  const found = rows().filter((row) => nameOf(row) === name);
  if (found.length !== 1) throw new Error(`${found.length} rows are called “${name}”, of ${JSON.stringify(names())}`);
  return found[0]!;
}

/** Presses a row, and waits until what that does is drawn */
export async function pressRow(name: string, given?: MouseEventInit): Promise<void> {
  click(rowOf(name), given);
  await settle();
}
