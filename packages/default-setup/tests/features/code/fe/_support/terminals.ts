// Terminals as a window shows them: over the real states of the Code surface, and drawn by the real pool, whose views are
// stand-ins (`./terminal-view.ts`).
import { defineComponent, h as element, type Component } from 'vue';
import { onTestFinished, vi } from 'vitest';
import { fakePrompts, fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { settle } from '@apackdev/sdk/testing/fe';
import { provide, useState } from '#generated/fe.ts';
import type { TerminalInfo, TerminalSettings } from '#features/terminal/be/types.ts';
import { mount, unmountAll } from '../../../../_support/page.ts';
import { startCode } from './code-surface.ts';
import { offered } from './on-screen.ts';
import { quietShell } from './shell.ts';
import { terminalInfo } from './terminal-host.ts';
import { fakeStream, lastView, sources, views, type FakeStream } from './terminal-view.ts';

vi.mock('@apackdev/terminal-view', async () => (await import('./terminal-view.ts')).viewModule());
const { default: TerminalHost } = await import('#features/code/fe/features/terminal/TerminalHost.vue');
const { loadDrawing } = await import('#features/code/fe/utils/terminal-pool.ts');
await loadDrawing();

/** Settings of the terminals, and what the person says to a question */
export interface Given {
  settings?: Partial<TerminalSettings>;
  confirm?: boolean | (() => Promise<boolean>);
}

/** Draws what shows terminals over the states of a Code that has these, for the test that calls it */
export async function showOver(component: Component, terminals: TerminalInfo[], { settings, confirm }: Given = {}) {
  views.length = 0;
  sources.length = 0;
  const streams: FakeStream[] = [];
  const prompts = fakePrompts({ confirm });
  startFeTestRuntime({
    prompts,
    settings: fakeSettings({ features: { 'default-setup/terminal': { bell: 'flash', ...settings } } }),
    stateSystem: quietShell(),
    terminalViews: (target) => {
      const stream = fakeStream(target);
      streams.push(stream);
      return stream;
    },
  });
  const h = await startCode();
  onTestFinished(() => {
    unmountAll();
    h.stop();
    stopFeTestRuntime();
    localStorage.clear();
  });
  /** Has the backend say what there is of terminals, which each window follows */
  const list = async (...now: TerminalInfo[]) => {
    h.tell('terminal', { type: 'terminal.REFRESH_LIST' });
    await h.latestAsk('LIST').answer(now);
    await settle();
  };
  await list(...terminals);
  const show = async () => {
    await mount(component, {}, (app) => provide(app, h.sys));
    await settle();
  };
  await show();
  return {
    ...h,
    prompts,
    list,
    /** The connections to a broker that were made, the newest last */
    streams,
    /** Takes it off the page, as going to another tab does */
    hide: () => unmountAll(),
    show,
  };
}

/**
 * Shows a terminal, for the test that calls it: `more` is what else there is to it, and `listsCommands` what its place gives
 * the host. The one in the panel is drawn, and the one whose tab is in front
 */
export async function showTerminal(
  more: Partial<TerminalInfo> = {},
  { listsCommands, ...given }: Given & { listsCommands?: boolean } = {},
) {
  const info = terminalInfo('term-1', more);
  const Place = defineComponent(() => {
    const { state: code, child } = useState('code');
    const { state } = useState(() => child('terminal'));
    return () => {
      const { panelTerminal, tabs } = code.value.data;
      return Object.values(state.value?.data.terminals ?? {})
        .filter(({ id }) => id === panelTerminal.id || id === tabs.active)
        .map((terminal) => element(TerminalHost, { key: terminal.id, terminalInfo: terminal as TerminalInfo, listsCommands }));
    };
  });
  return {
    ...(await showOver(Place, [info], given)),
    info,
    /** Right clicks in the terminal, and answers what its menu offers */
    menu: async () => {
      lastView().element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await settle();
      return offered();
    },
  };
}
