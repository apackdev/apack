// A new action or prompt is named as soon as it is there: its own row's name is the field the person types in, also when
// there are more of them than the panel had read.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { provide as providePackState } from '#generated/state-fe.ts';
import codeState from '#features/code/fe/state.ts';
import actionsState from '#features/actions/fe/state.ts';
import promptsState from '#features/prompts/fe/state.ts';
import { button, focused, mount, press, unmountAll } from '../../../../_support/page.ts';
import { startMachine } from '../_support/asks.ts';

vi.mock('#features/code/fe/features/CodePanelHeader.vue', () => ({ default: { render: () => null } }));
const { default: ActionsPanel } = await import('#features/code/fe/features/actions/ActionsPanel.vue');
const { default: PromptsPanel } = await import('#features/code/fe/features/prompts/PromptsPanel.vue');

const started = () => startMachine(codeState, { id: 'default-setup/code' });
let h: ReturnType<typeof started>;
let rows: { id: string; label: string }[];
const lists = new Set<() => void>();

/** One more row, which every list that is read hears of */
const add = (id: string, label: string) => {
  rows = [...rows, { id, label }];
  for (const tell of lists) tell();
};

beforeEach(async () => {
  rows = Array.from({ length: 25 }, (_, at) => ({ id: `row-${at + 1}`, label: `number ${at + 1}` }));
  startFeTestRuntime({
    client: {
      watchView: ({ args }, observer) => {
        const { limit } = args as { limit: number | null };
        const tell = () => {
          const read = rows.slice(0, limit ?? undefined);
          observer({ ok: true, commit: rows.length, value: { actions: read, prompts: read, totalCount: rows.length } } as never);
        };
        lists.add(tell);
        tell();
        return () => lists.delete(tell);
      },
    },
  });
  h = started();
  h.send({ type: 'SURFACE_STARTED', ownsAppLayout: true });
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory: '/work' });
});
afterEach(() => {
  unmountAll();
  h.stop();
  stopFeTestRuntime();
  lists.clear();
});

/** A panel, the surface it has a new one made by, and what that asks the backend */
const panels: [string, Component, () => void, string][] = [
  ['Action', ActionsPanel, () => h.sys.start('default-setup/actions', actionsState), 'CREATE_ACTION'],
  ['Prompt', PromptsPanel, () => h.sys.start('default-setup/prompts', promptsState), 'CREATE_PROMPT'],
];

it.each(panels)('%s: the new one of more than the panel had read', async (kind, panel, startSurface, create) => {
  startSurface();
  await mount(panel, {}, (app) => providePackState(app, h.sys));

  button(`New ${kind}`).focus();
  await press('Enter');
  expect(h.asksOf(create).map(({ event }) => event.label)).toEqual([`${kind} 26`]);
  add('row-26', `${kind} 26`);

  await vi.waitFor(() => expect(focused()).toBe(`${kind} name`));
  expect((document.activeElement as HTMLInputElement).value).toBe(`${kind} 26`);
  expect(document.activeElement?.getAttribute('data-edit-name')).toBe('row-26');
});
