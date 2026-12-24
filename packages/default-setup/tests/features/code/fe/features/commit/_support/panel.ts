// Source control's panel as a window has it: over the states of the Code surface, which ask of a backend that answers as a
// case says. What is on it is found as a person finds it, by the names of its rows and buttons.
import { onTestFinished, vi } from 'vitest';
import type { HistoryCommit } from '@apackdev/git';
import type { Value } from '@apackdev/state';
import { fakePrompts, fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { settle } from '@apackdev/sdk/testing/fe';
import { provide } from '#generated/fe.ts';
import type { CheckoutStatus } from '#features/sourceControl/be/types.ts';
import CommitPanel from '#features/code/fe/features/commit/CommitPanel.vue';
import type { CommitShape } from '#features/code/fe/features/commit/state.ts';
import { button, mount, unmountAll } from '../../../../../../_support/page.ts';
import { startCode } from '../../../_support/code-surface.ts';
import { quietShell } from '../../../_support/shell.ts';
import { statusOf } from './commit.ts';

export const REPOSITORY = '/work/repo';

interface Given {
  /** What git says of the checkout, but for what is as in one where nothing was changed */
  status?: Partial<CheckoutStatus>;
  /** Settings of source control's */
  settings?: Record<string, unknown>;
  /** What the person says to every question */
  confirm?: boolean;
  /** What the person writes where they are asked for a name */
  ask?: string;
}

/** Draws the panel over a repository whose status was read, for the test that calls it */
export async function openPanel({ status, settings = {}, confirm, ask }: Given = {}) {
  const prompts = fakePrompts({ confirm, ask });
  const written = vi.fn<(text: string) => Promise<boolean>>(async () => true);
  vi.stubGlobal('electronAPI', { clipboard: { writeText: written } });
  startFeTestRuntime({
    prompts,
    settings: fakeSettings({ features: { 'default-setup/sourceControl': { trailersRemovedOnCommit: [], ...settings } } }),
    stateSystem: quietShell(),
  });
  const h = await startCode({ baseDirectory: REPOSITORY });
  h.send({ type: 'SELECT_PANEL', panel: 'commit' });
  onTestFinished(() => {
    unmountAll();
    h.stop();
    stopFeTestRuntime();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  await mount(CommitPanel, {}, (app) => provide(app, h.sys));

  const panel = {
    ...h,
    prompts,
    /** What was put on the clipboard */
    written,
    commit: () => h.child('commit') as Extract<Value<CommitShape>, { at: 'open.hidden' | 'open.shown' }>,
    /** Has a part of source control do what another part of the window asks of it */
    tellPart: (part: 'history' | 'remotes', event: { type: string } & Record<string, unknown>) => {
      const handle = (h.sys.child as (of: unknown, name: string) => unknown)(h.childHandle('commit'), part);
      h.sys.send(handle as never, event as never);
    },
    /** The names of what was asked of the backend, in its order */
    asked: () => h.made.map(({ event }) => event.type),
    /** Answers what was asked last under a name, and waits until that is drawn */
    answer: async (ask: string, value?: unknown) => {
      await h.latestAsk(ask).answer(value);
      await settle();
    },
    refuse: async (ask: string, message: string, more: Record<string, unknown> = {}) => {
      await h.latestAsk(ask).refuse(message, { kind: 'git', ...more });
      await settle();
    },
    /** Has git's answer about the checkout be another one, as the button that reads it again does */
    reread: async (now: Partial<CheckoutStatus>) => {
      h.tell('commit', { type: 'commit.REFRESH_STATUS' });
      await panel.answer('readStatus', statusOf(now));
    },
  };
  await panel.answer('readStatus', statusOf(status));
  return panel;
}

export type Panel = Awaited<ReturnType<typeof openPanel>>;

/** What is said on the page, with its spaces as they are seen */
export const said = () => (document.body.textContent ?? '').replace(/\s+/g, ' ').trim();
/** What one part of the page says, or nothing where it isn't there */
export const saidBy = (id: string) => byTestId(id)?.textContent?.replace(/\s+/g, ' ').trim();
export const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

/** Presses a button, and waits until what that does is drawn */
export async function pressButton(name: string): Promise<void> {
  button(name).click();
  await settle();
}

const rowsOf = (tree: string) => [...document.querySelectorAll<HTMLElement>(`[role="tree"][aria-label="${tree}"] [role="treeitem"]`)];
const nameOf = (row: HTMLElement) => row.querySelector('.truncate')?.textContent?.trim();

/** What the rows under a name are called, in their order */
export const rows = (tree: string) => rowsOf(tree).map(nameOf);

export function row(tree: string, name: string): HTMLElement {
  const found = rowsOf(tree).filter((one) => nameOf(one) === name);
  if (found.length !== 1) throw new Error(`${found.length} rows of ${tree} are called "${name}", of ${JSON.stringify(rows(tree))}`);
  return found[0]!;
}

/** A button at the end of a row */
export function buttonOf(tree: string, name: string, label: string): HTMLButtonElement {
  const buttons = [...row(tree, name).querySelectorAll('button')];
  const found = buttons.find((one) => one.getAttribute('aria-label') === label);
  if (!found)
    throw new Error(`"${name}" offers ${JSON.stringify(buttons.map((one) => one.getAttribute('aria-label')))}, and not "${label}"`);
  return found;
}

const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
const labelOf = (item: HTMLElement) => item.querySelector('.truncate')?.textContent?.trim();

/** What the open menu offers */
export const offered = () => menuItems().map(labelOf);

/** Right clicks a row, and answers what its menu offers */
export async function menuOf(tree: string, name: string): Promise<(string | undefined)[]> {
  row(tree, name).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
  return offered();
}

/** Chooses from the open menu */
export async function choose(label: string): Promise<void> {
  const item = menuItems().find((one) => labelOf(one) === label);
  if (!item) throw new Error(`the menu offers ${JSON.stringify(offered())}, and not "${label}"`);
  item.click();
  await settle();
}

/** Writes in a field, in place of what it says */
export async function writeIn(field: HTMLElement | null, text: string): Promise<void> {
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) throw new Error('there is no such field');
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

/** A commit of the log, on top of another where one is named */
export const commitOf = (hash: string, ...parents: string[]): HistoryCommit => ({
  hash,
  parents,
  subject: `commit ${hash}`,
  authorName: 'A',
  authorEmail: 'a@example.com',
  date: '2026-11-14T00:00:00Z',
  refs: [],
});
