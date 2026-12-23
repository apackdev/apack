// The console's query is run from its text by key: the one the settings name, and F5
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { system } from '@apackdev/state';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import QueryEditor from '#features/database/fe/components/QueryEditor.vue';
import databaseState from '#features/database/fe/state.ts';
import { provide as providePackState } from '#generated/state-fe.ts';
import { fakeMonaco } from '../../../../_support/monaco.ts';
import { mount, press, unmountAll } from '../../../../_support/page.ts';

const load = vi.hoisted(() => ({ monaco: undefined as unknown }));
vi.mock('@apackdev/ui/monaco/load', () => ({ loadMonaco: async () => load.monaco }));

let fake: ReturnType<typeof fakeMonaco>;
let sys: ReturnType<typeof system>;
const asked: unknown[] = [];
beforeEach(() => {
  startFeTestRuntime({ catalog: { dsl: () => [], subscribe: () => () => {} } as never });
  fake = fakeMonaco();
  load.monaco = fake.monaco;
  asked.length = 0;
  sys = system({ side: 'window' });
  sys.attach({
    tell() {},
    ask: (_to, name, args, _progress, done) => {
      if (name === 'EXECUTE_QUERY') {
        asked.push((args as { code: string }).code);
        done({ ok: true, value: { result: [], executionTime: 1 } });
      }
      return () => {};
    },
    follow: () => ({ stop() {} }),
  });
});
afterEach(() => {
  unmountAll();
  sys.stop();
  stopFeTestRuntime();
});

async function open() {
  const database = sys.start('default-setup/database', databaseState);
  await mount(QueryEditor, { activeMode: 'query' }, (app) => providePackState(app, sys));
  await vi.waitFor(() => expect(fake.editors).toHaveLength(1));
  const [editor] = fake.editors;
  editor!.model!.type('query("Memo")');
  editor!.field.focus();
  await nextTick();
  return database;
}

it('runs what is typed on Cmd+Enter until the settings name another key, and on F5', async () => {
  const database = await open();
  expect(await press('Enter')).toBe(false);
  expect(asked).toEqual([]);
  expect(await press('Enter', { ctrlKey: true })).toBe(true);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain('query("Memo")');

  sys.send(database, {
    type: 'FEATURE_SETTINGS_UPDATED',
    settings: { hotkeys: { executeQuery: { key: 'e', modifiers: ['alt'] } } },
  } as never);
  await nextTick();
  await press('Enter', { ctrlKey: true });
  expect(asked).toHaveLength(1);
  await press('e', { altKey: true });
  await press('F5');
  expect(asked).toHaveLength(3);
});
