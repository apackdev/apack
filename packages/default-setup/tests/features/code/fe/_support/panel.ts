// One of Code's panels as a window has it: over the states of the Code surface, which ask of a backend that answers as a
// case says.
import { onTestFinished, vi } from 'vitest';
import type { Component } from 'vue';
import { fakePrompts, fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { settle } from '@apackdev/sdk/testing/fe';
import { provide } from '#generated/fe.ts';
import type { PanelType } from '#features/code/fe/inbox.ts';
import { mount, unmountAll } from '../../../../_support/page.ts';
import { startCode } from './code-surface.ts';
import { quietShell } from './shell.ts';

export const REPOSITORY = '/work/repo';

export interface PanelGiven {
  /** Settings of source control's */
  settings?: Record<string, unknown>;
  /** Settings of the terminals' */
  terminal?: Record<string, unknown>;
  /** What the person says to every question, or what they say to each */
  confirm?: boolean | (() => boolean | Promise<boolean>);
  /** What the person writes where they are asked for a name */
  ask?: string;
}

/** Draws a panel over a repository, for the test that calls it */
export async function showPanel(name: PanelType, panel: Component, { settings = {}, terminal = {}, confirm, ask }: PanelGiven) {
  const prompts = fakePrompts({ confirm, ask });
  const written = vi.fn<(text: string) => Promise<boolean>>(async () => true);
  vi.stubGlobal('electronAPI', { clipboard: { writeText: written } });
  const stored = fakeSettings({
    features: { 'default-setup/sourceControl': { trailersRemovedOnCommit: [], ...settings }, 'default-setup/terminal': terminal },
  });
  // What a state asks as work of its own goes over the same port
  startFeTestRuntime({ prompts, settings: stored, stateSystem: quietShell(), client: { ask: (...asked) => h.port.ask(...asked) } });
  const h = await startCode({ baseDirectory: REPOSITORY });
  h.send({ type: 'SELECT_PANEL', panel: name });
  onTestFinished(() => {
    unmountAll();
    h.stop();
    stopFeTestRuntime();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  const draw = () => mount(panel, {}, (app) => provide(app, h.sys));
  await draw();

  return {
    ...h,
    prompts,
    /** The settings as they are held, with each change that was made to them */
    settings: stored,
    /** What was put on the clipboard */
    written,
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
    /** Has the backend come back over the same folder, for which the shell draws the panel anew */
    reconnect: async () => {
      unmountAll();
      h.send({ type: 'SURFACE_STARTED', ownsAppLayout: true });
      await h.latestAsk('GET_CODE_START').answer({ baseDirectory: REPOSITORY, openedDirectory: REPOSITORY, settings: {} });
      await draw();
    },
  };
}
