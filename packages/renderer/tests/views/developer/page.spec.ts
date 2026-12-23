// The Developer page as the shell draws it: what the list beside the data leads to, and that a person who looks at the
// logs, goes back or starts the app again is where they were
import { HOST, type DataCatalog, type DeveloperFeature, type RowsRequest } from '@apackdev/host/fe';
import type { FeatureAsks, ViewsOf } from '@apackdev/sdk/define';
import type { Confirmation } from '@apackdev/sdk/fe';
import { byRole, fakePrompts, settle, startFeTestRuntime } from '@apackdev/sdk/testing/fe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { developerSurface } from '@/views/developer/surface';
import { fakeFeature } from '../../_support/feature.ts';
import { openSurface, windowSystem } from '../../_support/open-surface.ts';

vi.mock('@apackdev/ui/design/CodeEditor', () => import('../../_support/code-editor.ts'));

const catalog: DataCatalog = {
  types: [
    { name: 'Note', rows: 1, fields: ['title'] },
    { name: 'Thread', rows: 2, fields: ['label', 'status'] },
  ],
  relations: [{ kind: 'contains', count: 4 }],
  roles: [],
};

let sys: ReturnType<typeof windowSystem>;
let feature: ReturnType<typeof start>;
let prompts: ReturnType<typeof fakePrompts>;
let confirms: (confirmation: Confirmation) => boolean;
let page: Awaited<ReturnType<typeof openSurface>>;
let stop: () => void;
/** Why the database can't be read, when it can't */
let problem: string | undefined;

const start = () =>
  fakeFeature<ViewsOf<DeveloperFeature>, FeatureAsks<DeveloperFeature>>({
    views: {
      catalog: () => {
        if (problem) throw new Error(problem);
        return catalog;
      },
      savedQueries: () => [],
      rows: ({ type }: RowsRequest) => ({
        fields: ['id', 'other'],
        rows: [
          {
            id: `${type}-1`,
            cells: [
              { kind: 'text', text: `${type}-1` },
              { kind: 'row', text: 'Note-7' },
            ],
          },
        ],
        total: 1,
      }),
      row: ({ id }) => ({ id, type: 'Note', isInTrash: false, fields: [], roles: [], links: [] }),
      log: () => ({
        file: '/logs/app-events.log',
        lines: [],
        matching: 0,
        levels: { error: 0, warn: 0, info: 0, debug: 0 },
        sources: [],
        total: 0,
      }),
    },
    commands: { runCode: () => ({ result: [{ id: 'Note-x-3', title: 'Third' }], count: 1, ms: 1 }) },
  });

/** Opens the window's half of the app, which holds what a window remembers */
function openWindow() {
  sys = windowSystem();
  stop = startFeTestRuntime({
    stateSystem: sys,
    client: feature.client,
    prompts,
    catalog: { subscribe: () => () => {}, dsl: () => [] } as never,
  });
}
function closeWindow() {
  page.close();
  sys.stop();
  stop();
}

async function open() {
  page = await openSurface(sys, HOST.developer, developerSurface);
  await vi.dynamicImportSettled();
  await settle();
}

beforeEach(() => {
  localStorage.clear();
  problem = undefined;
  confirms = () => true;
  prompts = fakePrompts({ confirm: (confirmation) => confirms(confirmation) });
  feature = start();
  openWindow();
});
afterEach(closeWindow);

const trail = () => page.trail().map(({ label }) => label);
const text = () => page.root.textContent!.replace(/\s+/g, ' ');
const editor = () => page.root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Query"], textarea[aria-label="Transaction"]');
/** Chooses one of what the header offers */
const show = async (name: string) => {
  byRole('radio', name).click();
  await settle();
};
/** Presses something in the list of what the database holds, whose branch is opened first */
const choose = async (branch: string, name: string) => {
  const item = (label: string) =>
    [...page.root.querySelectorAll<HTMLElement>('[role="treeitem"]')].find((element) => element.textContent!.trim().startsWith(label));
  if (!item(name)) {
    item(branch)!.click();
    await settle();
  }
  item(name)!.click();
  await settle();
};

describe('the list of what the database holds', () => {
  it('leads to the rows of a type, and from there an id leads to the row it names', async () => {
    await open();
    expect(text()).toContain('Choose a type to see its rows');
    await choose('Types', 'Thread');
    expect(feature.read.rows).toMatchObject({ type: 'Thread' });
    expect(trail()).toEqual(['Developer', 'Thread']);

    byRole('button', 'Note-7').click();
    await settle();
    expect(trail()).toEqual(['Developer', 'Thread', 'Note-7']);
    expect(feature.read.row).toEqual({ id: 'Note-7' });
    // The type's own crumb leads back to its rows alone
    const [, type] = page.trail();
    page.send({ type: 'TRAIL_CLICK', target: type!.target, info: type!.info });
    await settle();
    expect(page.root.querySelector('section')).toBeNull();
    expect(trail()).toEqual(['Developer', 'Thread']);
  });

  it('leads to code that shows a field or a link, and in a console to code for a type too', async () => {
    await open();
    await choose('Links', 'contains');
    expect(editor()!.value).toContain("findRelations({ kind: 'contains' })");
    await choose('Types', 'Note');
    expect(editor()!.value).toContain("query('Note')");
    await show('Transaction');
    await choose('Fields', 'status');
    expect(editor()!.getAttribute('aria-label')).toBe('Transaction');
    expect(editor()!.value).toContain("has('status')");
  });

  it('takes the place of code a person wrote, when they cannot see it, only once they say so', async () => {
    await open();
    await show('Query');
    editor()!.value = 'return mine';
    editor()!.dispatchEvent(new Event('input', { bubbles: true }));
    await show('Rows');
    confirms = () => false;
    await choose('Fields', 'status');
    expect(prompts.confirmations).toMatchObject([{ action: 'Replace' }]);
    await show('Query');
    expect(editor()!.value).toBe('return mine');

    await show('Rows');
    confirms = () => true;
    await choose('Fields', 'status');
    expect(editor()!.value).toContain("has('status')");
    await show('Rows');
    await choose('Fields', 'label');
    expect(prompts.confirmations, 'what the list put there is nobody’s').toHaveLength(2);
  });

  it('is put into an editor that is open without a question, since that one can take it back', async () => {
    await open();
    await show('Query');
    editor()!.value = 'return mine';
    editor()!.dispatchEvent(new Event('input', { bubbles: true }));
    await choose('Types', 'Note');
    expect(editor()!.value).toContain("query('Note')");
    expect(prompts.confirmations).toEqual([]);
  });

  it('says why there is none', async () => {
    problem = 'the disk gave out';
    await open();
    expect(text()).toContain('the disk gave out');
  });
});

it('leads from what the code found to the row itself', async () => {
  await open();
  await show('Query');
  byRole('button', 'Run').click();
  await settle();
  page.root.querySelector('tbody td')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
  byRole('button', 'Open the row').click();
  await settle();
  expect(trail()).toEqual(['Developer', 'Note', 'Note-x-3']);
});

describe('where a person was', () => {
  it('is where they are again after the logs, and among the rows after a console', async () => {
    await open();
    await choose('Types', 'Thread');
    await show('Logs');
    expect(trail()).toEqual(['Developer', 'Logs']);
    await show('Data');
    expect(trail()).toEqual(['Developer', 'Thread']);

    await show('Query');
    await show('Logs');
    await show('Data');
    expect(trail(), 'the console was what was left').toEqual(['Developer', 'Query']);
    await show('Rows');
    expect(trail()).toEqual(['Developer', 'Thread']);
  });

  it('is a place to go back to, and where the app opens the page the next time', async () => {
    await open();
    await choose('Types', 'Thread');
    await show('Logs');
    page.send({ type: 'NAVIGATE_BACK' });
    await settle();
    expect(trail()).toEqual(['Developer', 'Thread']);
    await show('Transaction');
    closeWindow();
    openWindow();
    await open();
    expect(trail()).toEqual(['Developer', 'Transaction']);
  });
});
