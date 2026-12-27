// The console: its code runs and is stopped, what came back is shown for what it is, and code comes into the editor from
// the examples, from what was saved and from a request in words
import type { CodeAnswer, CodeRequest, DataCatalog, DeveloperFeature, SavedQuery } from '@apackdev/host/fe';
import type { FeatureAsks, ViewsOf } from '@apackdev/sdk/define';
import type { Confirmation } from '@apackdev/sdk/fe';
import { byRole, fakePrompts, mount, press, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { fakeFeature, Refusal } from '../../../_support/feature.ts';

vi.mock('@apackdev/ui/design/CodeEditor', () => import('../../../_support/code-editor.ts'));
const { default: ConsoleView } = await import('@/views/developer/data/ConsoleView.vue');

type Kind = CodeRequest['kind'];

/** What the backend does with code, which a case says */
let answer: (request: CodeRequest) => CodeAnswer | Promise<CodeAnswer>;
let written: (asked: { kind: Kind; words: string }) => string | Promise<string>;
let feature: ReturnType<typeof start>;
let prompts: ReturnType<typeof fakePrompts>;
let confirms: (confirmation: Confirmation) => boolean;
let name: string | undefined;
let stop: () => void;

const start = () =>
  fakeFeature<ViewsOf<DeveloperFeature>, FeatureAsks<DeveloperFeature>>({
    views: {},
    commands: {
      runCode: (request) => answer(request),
      writeCode: (asked) => written(asked),
      saveQuery: () => 'SavedQuery-1',
      deleteRow: () => true,
    },
  });

beforeEach(() => {
  answer = () => ({ result: 'done', ms: 1 });
  written = () => 'return 1\n';
  confirms = () => true;
  name = 'All';
  feature = start();
  prompts = fakePrompts({ confirm: (confirmation) => confirms(confirmation), ask: () => name });
  stop = startFeTestRuntime({
    client: feature.client,
    prompts,
  });
});
afterEach(() => {
  unmountAll();
  stop();
  localStorage.clear();
  vi.restoreAllMocks();
});

const catalog: DataCatalog = { types: [{ name: 'Thread', rows: 3, fields: ['label'] }], relations: [] };

async function console(kind: Kind = 'query', saved: SavedQuery[] = []) {
  const followed: string[] = [];
  const props = reactive({
    kind,
    catalog,
    saved,
    isType: (type: string) => type === 'Thread',
    onFollow: (id: string) => followed.push(id),
  });
  const root = await mount(ConsoleView, props);
  const editor = () => root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Query"], textarea[aria-label="Transaction"]')!;
  return {
    root,
    followed,
    editor,
    /** What is under the editor, as text */
    result: () => (root.lastElementChild!.textContent ?? '').replace(/\s+/g, ' ').trim(),
    write: async (code: string) => {
      editor().value = code;
      editor().dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
    },
  };
}
const run = async () => {
  byRole('button', 'Run').click();
  await settle();
};
const ran = () => feature.asked.filter(([command]) => command === 'runCode').map(([, request]) => request);

describe('the code runs', () => {
  it('by the button, by ⌘Enter and by F5, and starts with some that works on what is there', async () => {
    const { editor } = await console();
    expect(editor().value).toContain("query.of('Thread')");
    await run();
    editor().focus();
    expect(await press('Enter', { ctrlKey: true })).toBe(false);
    await settle();
    expect(await press('F5')).toBe(false);
    await settle();
    expect(ran()).toEqual(Array.from({ length: 3 }, () => ({ kind: 'query', code: editor().value, limit: 5_000 })));
  });

  it('once at a time, and not when there is none', async () => {
    let finish!: (answer: CodeAnswer) => void;
    answer = () => new Promise((resolve) => (finish = resolve));
    const { write, editor, result } = await console('transaction');
    await run();
    byRole('button', 'Running…').click();
    editor().focus();
    await press('F5');
    expect(ran()).toHaveLength(1);
    finish({ ms: 2 });
    await settle();
    expect(result()).toContain('Done');
    await write('  ');
    await press('F5');
    expect(ran()).toHaveLength(1);
  });

  it('on while a person looks at something else, and its answer is there when they are back', async () => {
    let finish!: (answer: CodeAnswer) => void;
    answer = () => new Promise((resolve) => (finish = resolve));
    const { write } = await console();
    await write('return 42');
    await run();
    unmountAll();
    const back = await console();
    expect(back.editor().value).toBe('return 42');
    byRole('button', 'Stop');
    finish({ result: 42, ms: 2 });
    await settle();
    expect(back.result()).toContain('42');
    byRole('button', 'Run');
  });

  it('until a person stops it, which says what goes on all the same', async () => {
    answer = () => new Promise(() => {});
    const { result } = await console();
    await run();
    byRole('button', 'Stop').click();
    await settle();
    expect(result()).toContain('Stopped');
    expect(result()).toContain('for a few seconds');
    byRole('button', 'Run');
  });

  it('to an end that no person can hurry, when it writes', async () => {
    answer = () => new Promise(() => {});
    await console('transaction');
    await run();
    expect(() => byRole('button', 'Stop')).toThrow();
  });

  it('as long as it needs, once a person agrees to wait for one that took too long', async () => {
    answer = ({ isUnlimited }) => {
      if (isUnlimited) return { result: 'all of it', ms: 20_000 };
      throw new Refusal('too-long', 'Stopped after 10 seconds');
    };
    const { result } = await console();
    await run();
    expect(result()).toContain('Stopped after 10 seconds');
    confirms = () => false;
    byRole('button', 'Run without a time limit…').click();
    await settle();
    expect(ran()).toHaveLength(1);
    confirms = () => true;
    byRole('button', 'Run without a time limit…').click();
    await settle();
    expect(ran()[1]).toMatchObject({ isUnlimited: true });
    expect(result()).toContain('all of it');
    expect(result()).toContain('20.00 s');
  });
});

describe('what came back is shown', () => {
  it.each([
    ['a number', { result: 0, count: undefined }, '0'],
    ['a no', { result: false }, 'false'],
    ['an empty text', { result: '' }, 'empty'],
    ['nothing at all', { result: null }, 'null'],
    ['an empty list', { result: [], count: 0 }, 'Returned an empty list'],
    ['a list of values', { result: ['a', 'b'], count: 2 }, '2 values'],
    ['no answer', {}, 'The code returned nothing'],
    ['an object', { result: { depth: 3 } }, 'depth'],
    ['too much of it', { size: 9_000_000, count: 12 }, 'too large to show'],
  ] as const)('%s', async (_what, answered, words) => {
    answer = () => ({ ...answered, ms: 0.5 });
    const { result } = await console();
    await run();
    expect(result()).toContain(words);
    expect(result()).toContain('0.500 ms');
  });

  it('what failed, in the words of the code', async () => {
    answer = () => {
      throw new Refusal('code', 'nothing is not defined');
    };
    const { result } = await console();
    await run();
    expect(result()).toContain('nothing is not defined');
    expect(() => byRole('button', 'Run without a time limit…')).toThrow();
  });

  it('how the rows were found, with a warning where there was no index to find them by', async () => {
    const plan = { accessPath: 'PrimaryScan', indexes: [] as string[], rowsScanned: 900, linksScanned: 0, rowsReturned: 1 };
    answer = () => ({ result: plan, ms: 2 });
    const { root, result } = await console();
    await run();
    expect(result()).toContain('1 row found, 900 scanned');
    expect(root.querySelector('dl .text-warning')!.textContent).toBe('None');

    plan.indexes.push('state');
    await run();
    expect(result()).toContain('state');
    expect(root.querySelector('dl .text-warning')).toBeNull();
  });

  it('rows a page at a time, one of them whole beside them, and those that were deleted no more', async () => {
    const rows = Array.from({ length: 150 }, (_, at) => ({ id: `Thread-${at}`, label: `Name ${at}` }));
    answer = () => ({ result: rows, count: 9_000, ms: 1 });
    const { root, result, followed } = await console();
    await run();
    expect(result()).toContain('The first 150 of 9,000 rows');
    expect(root.querySelectorAll('tbody tr')).toHaveLength(100);
    byRole('button', 'Next rows').click();
    await settle();
    root.querySelectorAll('tbody tr')[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(root.querySelector('section')!.textContent).toContain('Name 101');
    byRole('button', 'Open row').click();
    expect(followed).toEqual(['Thread-101']);

    root.querySelectorAll('tbody tr')[1]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await settle();
    byRole('menuitem', 'Delete…').click();
    await settle();
    expect(feature.asked.at(-1)).toEqual(['deleteRow', { id: 'Thread-101' }]);
    expect(result()).toContain('The first 149 of 8,999 rows');
    expect(result()).not.toContain('Name 101');
  });

  it('from its start again when the code runs again, with none of what was open before', async () => {
    const rows = Array.from({ length: 150 }, (_, at) => ({ id: `Thread-${at}` }));
    answer = () => ({ result: rows, count: 150, ms: 1 });
    const { root } = await console();
    const press = async (at: number) => {
      root.querySelectorAll('tbody tr')[at]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();
    };
    await run();
    byRole('button', 'Next rows').click();
    await settle();
    await press(1);
    expect(root.querySelector('section')!.textContent).toContain('Thread-101');
    await press(1);
    expect(root.querySelector('section'), 'pressed again, it is closed').toBeNull();
    await press(2);
    await run();
    expect(root.querySelector('tbody tr')!.textContent!.trim()).toBe('Thread-0');
    expect(root.querySelector('section')).toBeNull();
  });
});

it('is as high an editor as it was made, from the height it was seen in', async () => {
  const heightOf = (editor: HTMLElement) => editor.parentElement!.style.flexBasis;
  const { editor } = await console();
  expect(heightOf(editor())).toBe('260px');
  // The window is too low for all of it
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
  byRole('separator', 'Resize the editor').focus();
  await press('ArrowDown');
  expect(heightOf(editor())).toBe('216px');
  unmountAll();
  expect(heightOf((await console()).editor())).toBe('216px');
});

describe('code for the editor', () => {
  const saved: SavedQuery[] = [
    { id: 'SavedQuery-1', name: 'All', kind: 'query', code: 'return 1' },
    { id: 'SavedQuery-2', name: 'Clean up', kind: 'transaction', code: 'return 2' },
  ];
  const shelf = async () => {
    byRole('button', 'Saved and examples').click();
    await settle();
  };

  it('comes from what was saved of its kind, and from the examples', async () => {
    const { editor } = await console('query', saved);
    await shelf();
    expect(() => byRole('button', 'Clean up')).toThrow();
    byRole('button', 'All').click();
    await settle();
    expect(editor().value).toBe('return 1');
    await shelf();
    [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')]
      .find((button) => button.textContent!.includes('Newest rows'))!
      .click();
    await settle();
    expect(editor().value).toContain("query.of('Thread')");
    byRole('button', 'Clear').click();
    await settle();
    expect(editor().value).toBe('');
  });

  it('is saved under a name, and in the place of other code only when a person says so', async () => {
    const { write } = await console('query', saved);
    await write('return 3');
    confirms = () => false;
    byRole('button', 'Save…').click();
    await settle();
    expect(prompts.confirmations).toMatchObject([{ title: 'Replace “All”?' }]);
    expect(feature.asked).toEqual([]);

    name = 'Clean up';
    byRole('button', 'Save…').click();
    await settle();
    expect(feature.asked, 'the other kind has a name of its own').toEqual([
      ['saveQuery', { kind: 'query', name: 'Clean up', code: 'return 3' }],
    ]);
    name = undefined;
    byRole('button', 'Save…').click();
    await settle();
    expect(feature.asked).toHaveLength(1);
  });

  it('is deleted from what was saved once a person says so', async () => {
    await console('query', saved);
    await shelf();
    byRole('button', 'Delete All…').click();
    await settle();
    expect(feature.asked).toEqual([['deleteRow', { id: 'SavedQuery-1' }]]);
  });
});

describe('code asked for in words', () => {
  const ask = async (words: string) => {
    byRole('button', 'Ask an agent').click();
    await settle();
    const field = document.activeElement as HTMLTextAreaElement;
    expect(field.getAttribute('aria-label') ?? field.labels?.[0]?.textContent).toContain('Describe what you want to');
    field.value = words;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    return field;
  };

  it('takes the place of what is in the editor, and waits there to be run', async () => {
    const { editor } = await console('transaction');
    await ask('Name them all');
    await press('Enter');
    await settle();
    expect(feature.asked).toEqual([['writeCode', { kind: 'transaction', words: 'Name them all' }]]);
    expect(editor().value).toBe('return 1\n');
  });

  it('says why there is none, and can be waited for no longer', async () => {
    written = () => {
      throw new Refusal('no-answer', 'No agent is available');
    };
    const { root, editor } = await console();
    const before = editor().value;
    await ask('One');
    await press('Enter');
    await settle();
    expect(root.textContent).toContain('No agent is available');

    written = () => new Promise(() => {});
    await press('Enter');
    await settle();
    await press('Enter');
    expect(feature.asked, 'once for each time it is waited for').toHaveLength(2);
    expect(editor().readOnly).toBe(true);
    expect(root.textContent).not.toContain('No agent is available');
    byRole('button', 'Stop').click();
    await settle();
    expect([editor().readOnly, editor().value]).toEqual([false, before]);
  });

  it('goes to a new line with Shift, takes the word an input method offers, and is put away with Escape', async () => {
    const { root } = await console();
    await ask('One');
    expect(await press('Enter', { shiftKey: true })).toBe(true);
    expect(await press('Enter', { isComposing: true })).toBe(true);
    expect(feature.asked).toEqual([]);
    await press('Escape');
    await settle();
    expect(root.querySelector('form')).toBeNull();
  });
});
