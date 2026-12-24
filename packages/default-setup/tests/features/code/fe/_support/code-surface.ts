// The Code surface over its real states, for the specs of what is open in it: a case opens and types as its screen has it
// do, and answers what the backend is asked. A spec that starts it mocks the pool of the terminals' views.
import type { Read } from '@apackdev/state';
import type { FileContent } from '#features/code/be/types.ts';
import codeState, { type CodeEvent } from '#features/code/fe/state.ts';
import type { EditedText } from '#features/code/fe/tabs/edited-text.ts';
import type { Place } from '#features/code/fe/tabs/file.ts';
import { labelOf, type CodeTab } from '#features/code/fe/tabs/tabs.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';
import { startMachine } from './asks.ts';

export const FOLDER = '/work/packages/app';

/** What a case says of a terminal, beside its id */
type SaidOfTerminal = Partial<Omit<TerminalInfo, 'id'>>;

/** What a tab's state holds, as far as the specs read it */
interface Held {
  kind?: FileContent['kind'];
  content?: string;
  text?: EditedText;
  failure?: string;
  goTo?: { line: number; column?: number };
  diff?: { originalContent?: string; modifiedContent?: string };
}

/** Starts it as the shell does, over a folder, with the tabs that are stored */
export async function startCode({
  baseDirectory = FOLDER,
  settings = {},
  ownsAppLayout = true,
}: { baseDirectory?: string; settings?: object; ownsAppLayout?: boolean } = {}) {
  const h = startMachine(codeState, { id: 'default-setup/code' });
  h.send({ type: 'SURFACE_STARTED', ownsAppLayout });
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory, openedDirectory: baseDirectory, settings });

  const data = () => h.read().data;
  const send = (event: CodeEvent) => h.send(event as never);
  const tell = (name: string, event: { type: string; [field: string]: unknown }, key?: string) =>
    h.sys.send(h.childHandle(name, key) as never, event as never);

  /** An open tab, by its path, or by its id where it is of no file */
  const tab = (named: string): Read<CodeTab> => {
    const { tabs } = data().tabs;
    const found = tabs.find((one) => ('path' in one ? one.path : one.id) === named);
    if (!found) throw new Error(`${named} is not open; open are ${tabs.map(labelOf).join(', ') || 'none'}`);
    return found;
  };
  const stateOf = ({ kind, id }: Read<CodeTab>) => [kind === 'pull-request' ? 'pullRequestDiff' : kind, id] as const;
  const latestOf = (name: string, path: string) => {
    const asked = h.asksOf(name).findLast(({ event }) => event.path === path);
    if (!asked) throw new Error(`${name} was not asked of ${path}`);
    return asked;
  };

  let versions = 0;
  const newVersion = () => `version ${++versions}`;
  const fileOf = (content: string, kind: FileContent['kind'] = 'text'): FileContent => ({
    kind,
    content,
    size: content.length,
    version: newVersion(),
  });
  const landed = (path: string, content: string, kind?: FileContent['kind']) => latestOf('readFile', path).answer(fileOf(content, kind));

  return {
    ...h,
    send,
    tell,
    data,
    tab,
    latestOf,
    fileOf,
    landed,
    /** What the open tabs are called, in their order */
    names: () => data().tabs.tabs.map(labelOf),
    /** What the tab in front is called */
    inFront: () => {
      const front = data().tabs.tabs.find(({ id }) => id === data().tabs.active);
      return front && labelOf(front);
    },
    held: (named: string) => (h.child(...stateOf(tab(named))) as { data: Held }).data,
    type: (named: string, text: string) => {
      const [name, id] = stateOf(tab(named));
      tell(name, { type: 'TYPED', text }, id);
    },
    click: (path: string, more: { editorMode?: 'richText' | 'plainText'; at?: Place } = {}) => send({ type: 'OPEN_FILE', path, ...more }),
    /** Opens a file as a click in the tree does, and has it stay */
    open: async (path: string, content = 'on disk\n') => {
      send({ type: 'OPEN_FILE', path });
      await landed(path, content);
      send({ type: 'KEEP_TAB', id: tab(path).id });
    },
    close: (...named: string[]) => send({ type: 'CLOSE_TABS', ids: named.map((one) => tab(one).id) }),
    changedOnDisk: (path: string) => latestOf('waitForChange', path).answer(newVersion()),
    /** The files that are waited for, which is until another version of them is on disk */
    watched: () => h.asksOf('waitForChange').flatMap(({ stopped, ended, event }) => (stopped || ended ? [] : [event.path])),
    /** The file the tree shows */
    revealed: () => (h.child('explorer') as { data: { revealPath: string | null } }).data.revealPath,
    /** Has the terminal feature list these, which each window follows. One is named by its id, or given with what else it is */
    listTerminals: async (...terminals: (string | (SaidOfTerminal & { id: string }))[]) => {
      tell('terminal', { type: 'terminal.REFRESH_LIST' });
      await h.latestAsk('LIST').answer(terminals.map((one) => (typeof one === 'string' ? aTerminal(one) : aTerminal(one.id, one))));
    },
    /** Opens a terminal in a tab of its own */
    openTerminal: async (id: string) => {
      tell('terminal', { type: 'terminal.CREATE', target: 'tab' });
      await h.latestAsk('CREATE').answer(aTerminal(id));
    },
  };
}

export type CodeSurface = Awaited<ReturnType<typeof startCode>>;

/** A terminal that runs, with what a window draws it from and what a case says of it */
export const aTerminal = (id: string, more: SaidOfTerminal = {}): TerminalInfo => ({
  id: id as TerminalInfo['id'],
  session: `session-of-${id}`,
  pid: null,
  generation: 1,
  title: 'zsh',
  shell: '/bin/zsh',
  cwd: '/repo',
  submit: '\n',
  active: true,
  statuses: [],
  ...more,
});
