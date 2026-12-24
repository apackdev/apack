// @vitest-environment jsdom
// A form drawn from a schema: when what is written is kept, what is said about what can't be, and lists of lines
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick, shallowRef } from 'vue';
import { byRole, mountHeld, press, unmountAll } from '@apackdev/sdk/testing/fe';
import type { SettingsWriteResult } from '@apackdev/sdk/types';
import SchemaForm, { foundInForm } from '../../src/components/SchemaForm.vue';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

/** Lets what was answered arrive: the store's answer, and what is drawn after it */
async function answered() {
  for (let turn = 0; turn < 4; turn++) await nextTick();
}

const field = (name: string) => byRole('textbox', name) as HTMLInputElement;

async function type(element: HTMLElement, text: string) {
  element.focus();
  (element as HTMLInputElement).value = text;
  element.dispatchEvent(new Event('input', { bubbles: true }));
  await answered();
}

async function leave() {
  (document.activeElement as HTMLElement).blur();
  await answered();
}

async function click(role: string, name: string) {
  byRole(role, name).click();
  await answered();
}

const text = () => document.body.textContent!;
const spin = () => document.querySelector<HTMLInputElement>('input[type="number"]')!;

/** How long typing rests before a form that saves by itself saves it */
const PAUSE = 500;

const interval = { type: 'number', title: 'Interval', minimum: 60, 'x-unit': 'seconds' };

describe('a form its owner holds', () => {
  const schema = {
    type: 'object',
    properties: { branch: { type: 'string', title: 'Branch' }, interval, isDraft: { type: 'boolean', title: 'As a draft' } },
    required: ['branch', 'interval'],
  };

  async function draw(modelValue: Record<string, unknown>) {
    let form: { check(): boolean } | undefined;
    const held = await mountHeld(SchemaForm, { schema, modelValue, ref: (it: typeof form) => void (form = it) });
    return { ...held, check: () => form!.check() };
  }

  it('gives it what is written as it is written, and only what can be kept', async () => {
    const { changes } = await draw({ interval: 60 });
    await type(field('Branch'), 'm');
    expect(changes).toEqual([['modelValue', { interval: 60, branch: 'm' }]]);

    await type(spin(), '5');
    await type(spin(), '');
    expect(changes).toHaveLength(1);

    await type(spin(), '90');
    expect(changes.at(-1)).toEqual(['modelValue', { interval: 90, branch: 'm' }]);
  });

  it('says what is wrong once a field is left, and not while it is written', async () => {
    await draw({ branch: 'main', interval: 60 });
    await type(spin(), '5');
    expect(text()).not.toContain('At least 60 seconds');

    await leave();
    expect(text()).toContain('At least 60 seconds');
    expect(spin().getAttribute('aria-invalid')).toBe('true');
  });

  it('takes back what it said as it is put right', async () => {
    const { changes } = await draw({ branch: 'main', interval: 60 });
    await type(spin(), '5');
    await leave();
    await type(spin(), '55');
    expect(text()).toContain('At least 60 seconds');
    await type(spin(), '555');
    expect(text()).not.toContain('At least 60 seconds');
    expect(changes).toEqual([['modelValue', { branch: 'main', interval: 555 }]]);
  });

  it('checks the fields nobody touched too, and goes to the first that is wrong', async () => {
    const { check } = await draw({});
    expect(check()).toBe(false);
    await answered();
    expect(text()).toContain('Write something here');
    expect(text()).toContain('Write a number');
    expect(document.activeElement).toBe(field('Branch'));
  });

  it('is right as it is with every needed field in it', async () => {
    const { check } = await draw({ branch: 'main', interval: 60 });
    expect(check()).toBe(true);
    await answered();
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it('shows what its owner makes of it', async () => {
    const { props } = await draw({ branch: 'main', interval: 60 });
    props.modelValue = { branch: 'next', interval: 60, isDraft: true };
    await answered();
    expect(field('Branch').value).toBe('next');
    expect(byRole('switch', 'As a draft').getAttribute('aria-checked')).toBe('true');
  });
});

describe('a form that saves by itself', () => {
  const schema = {
    type: 'object',
    properties: {
      path: { type: 'string', title: 'Path', default: '' },
      interval: { ...interval, default: 300 },
      preview: { type: 'boolean', title: 'Preview', default: true },
      note: { type: 'string', title: 'Note' },
      trusted: { type: 'array', title: 'Trusted', default: [], items: { type: 'string', readOnly: true } },
    },
  };
  const defaults: Record<string, unknown> = { path: '', interval: 300, preview: true, trusted: [] };

  /** Over a store that keeps what it is given, unless `refusal` says why it can't */
  async function draw(given: Record<string, unknown> = {}, refusal?: string) {
    /** Makes something else what is stored, as another window does */
    const put = (values: Record<string, unknown>) => {
      props.modelValue = { ...(props.modelValue as object), ...values };
    };
    const store = (name: string, value: unknown): Promise<SettingsWriteResult> => {
      if (refusal) return Promise.resolve({ status: 'refused', problems: [refusal] });
      put({ [name]: value });
      return Promise.resolve({ status: 'saved' });
    };
    const save = vi.fn((path: readonly string[], value: unknown) => store(path[0], value));
    const reset = vi.fn((path: readonly string[]) => store(path[0], defaults[path[0]]));
    const { props, changes } = await mountHeld(SchemaForm, { schema, modelValue: { ...defaults, ...given } as unknown, save, reset });
    return { save, reset, put, changes };
  }

  /** Writes a text and rests, which saves it */
  async function typeAndRest(element: HTMLElement, text: string) {
    await type(element, text);
    vi.advanceTimersByTime(PAUSE);
    await answered();
  }

  it('saves a text once the typing rests', async () => {
    const { save, changes } = await draw();
    await type(field('Path'), '/op');
    vi.advanceTimersByTime(PAUSE - 1);
    await type(field('Path'), '/opt');
    vi.advanceTimersByTime(PAUSE - 1);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledExactlyOnceWith(['path'], '/opt');
    // It is the store's to say what it holds then
    expect(changes).toEqual([]);
  });

  it.each([
    ['the field is left', leave],
    ['Enter is pressed', () => press('Enter')],
    ['the page goes away', () => Promise.resolve(unmountAll())],
  ])('saves it at once when %s', async (_when, act) => {
    const { save } = await draw();
    await type(field('Path'), '/opt');
    await act();
    expect(save).toHaveBeenCalledExactlyOnceWith(['path'], '/opt');
    vi.advanceTimersByTime(PAUSE);
    expect(save).toHaveBeenCalledOnce();
  });

  it('saves a choice as it is made', async () => {
    const { save } = await draw();
    await click('switch', 'Preview');
    expect(save).toHaveBeenCalledExactlyOnceWith(['preview'], false);
  });

  it('says beside a field for a moment that it was saved, or reset', async () => {
    const said = () => Array.from(document.querySelectorAll('[role="status"]'), ({ textContent }) => textContent).filter(Boolean);
    await draw({ interval: 90 });
    await click('switch', 'Preview');
    expect(said()).toEqual(['Saved']);
    vi.runAllTimers();
    await answered();
    expect(said()).toEqual([]);

    await click('button', 'Reset Interval');
    expect(said()).toEqual(['Saved']);
    await type(spin(), '9');
    expect(said()).toEqual([]);
  });

  it('saves nothing that can’t be kept, and nothing that is as it was', async () => {
    const { save } = await draw();
    await type(spin(), '5');
    vi.advanceTimersByTime(PAUSE);
    await leave();
    expect(text()).toContain('At least 60 seconds');

    await type(spin(), '300');
    await leave();
    expect(text()).not.toContain('At least 60 seconds');
    expect(save).not.toHaveBeenCalled();
  });

  it('says why a text was refused beside it, and leaves it to be put right', async () => {
    await draw({}, 'There is no such file');
    await type(field('Path'), '/nowhere');
    await leave();
    expect(field('Path').value).toBe('/nowhere');
    expect(field('Path').getAttribute('aria-invalid')).toBe('true');
    expect(text()).toContain('There is no such file');
  });

  it('saves a text again that was refused, since it may be right by now', async () => {
    const { save } = await draw({}, 'There is no such file');
    await typeAndRest(field('Path'), '/new');
    expect(text()).toContain('There is no such file');
    save.mockResolvedValueOnce({ status: 'saved' });
    await press('Enter');
    expect(save).toHaveBeenCalledTimes(2);
    expect(text()).not.toContain('There is no such file');
  });

  it('shows what is stored again when a choice was refused', async () => {
    await draw({}, 'Not now');
    await click('switch', 'Preview');
    const preview = byRole('switch', 'Preview');
    expect(preview.getAttribute('aria-checked')).toBe('true');
    // Which is read out with it
    expect(document.getElementById(preview.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Not now');
  });

  it('shows a name again that was refused to be taken away, and why', async () => {
    await draw({ trusted: ['/work/a'] }, 'Another window changed it');
    await click('button', 'Remove /work/a');
    expect(byRole('button', 'Remove /work/a')).toBeTruthy();
    expect(text()).toContain('Another window changed it');
  });

  it('gives up what couldn’t be saved for what is stored from elsewhere', async () => {
    const { put } = await draw({}, 'There is no such file');
    await type(field('Path'), '/nowhere');
    await leave();
    put({ path: '/usr/bin/git' });
    await answered();
    expect(field('Path').value).toBe('/usr/bin/git');
    expect(text()).not.toContain('There is no such file');
  });

  it('gives up what it saved for what is stored from elsewhere, and doesn’t save it again', async () => {
    const { save, put } = await draw();
    await typeAndRest(field('Path'), '/opt');
    put({ path: '/usr/bin/git' });
    await answered();
    expect(field('Path').value).toBe('/usr/bin/git');

    await leave();
    expect(field('Path').value).toBe('/usr/bin/git');
    expect(save).toHaveBeenCalledExactlyOnceWith(['path'], '/opt');
  });

  it('gives up a text that says what was stored already in the same way', async () => {
    const { save, put } = await draw({ path: '/opt' });
    await type(field('Path'), '/op');
    await typeAndRest(field('Path'), '/opt');
    put({ path: '/usr/bin/git' });
    await answered();
    await leave();
    expect(field('Path').value).toBe('/usr/bin/git');
    expect(save).not.toHaveBeenCalled();
  });

  it('goes on with a text that was written on when another is stored from elsewhere', async () => {
    const { save, put } = await draw();
    await typeAndRest(field('Path'), '/opt');
    await type(field('Path'), '/opt/git');
    put({ path: '/usr/bin/git' });
    await answered();
    expect(field('Path').value).toBe('/opt/git');

    await leave();
    expect(save.mock.lastCall).toEqual([['path'], '/opt/git']);
  });

  it('leaves a text as it is written while the store has it in another form, and saves it once', async () => {
    const { save, put } = await draw();
    save.mockImplementation((_path, value) => {
      put({ note: String(value).replace(/^(\d{3})(\d{4})$/, '$1-$2') });
      return Promise.resolve({ status: 'saved' });
    });
    await typeAndRest(field('Note'), '5550123');
    expect(field('Note').value).toBe('5550123');

    await leave();
    expect(field('Note').value).toBe('555-0123');
    expect(save).toHaveBeenCalledOnce();
  });

  it('keeps what is written back to what it was while the save is on its way', async () => {
    const { save, put } = await draw({ path: '/opt' });
    const answer = Promise.withResolvers<SettingsWriteResult>();
    save.mockImplementationOnce(() => answer.promise);
    await typeAndRest(field('Path'), '/opt/git');
    await type(field('Path'), '/opt');
    put({ path: '/opt/git' });
    answer.resolve({ status: 'saved' });
    await answered();
    expect(field('Path').value).toBe('/opt');

    vi.advanceTimersByTime(PAUSE);
    await answered();
    expect(save.mock.lastCall).toEqual([['path'], '/opt']);
  });

  it('offers to reset only what isn’t its default, and goes on from its control', async () => {
    const { reset } = await draw({ interval: 90 });
    expect(document.querySelectorAll('button[aria-label^="Reset"]')).toHaveLength(1);
    byRole('button', 'Reset Interval').focus();
    await click('button', 'Reset Interval');
    expect(reset).toHaveBeenCalledExactlyOnceWith(['interval']);
    expect(spin().value).toBe('300');
    expect(document.activeElement).toBe(spin());
  });

  it('has none for a default as well as anything else', async () => {
    const none = { type: 'object', properties: { note: { type: ['string', 'null'], title: 'Note' } } };
    const modelValue: { note: string | null } = { note: 'mine' };
    const { props } = await mountHeld(SchemaForm, { schema: none, defaults: { note: null }, modelValue, reset: vi.fn() });
    expect(byRole('button', 'Reset Note')).toBeTruthy();
    props.modelValue = { note: null };
    await answered();
    expect(document.querySelector('button[aria-label^="Reset"]')).toBeNull();
  });

  it('says what only its owner finds wrong with a field, until it is right', async () => {
    const problem = shallowRef<string | undefined>('The path is the same');
    await mountHeld(SchemaForm, {
      schema,
      modelValue: { path: '/opt', note: '/opt' },
      save: vi.fn(),
      problemOf: ([name]: readonly string[]) => (name === 'note' ? problem.value : undefined),
    });
    expect([...document.querySelectorAll('[aria-invalid="true"]')]).toEqual([field('Note')]);
    expect(text()).toContain('The path is the same');
    problem.value = undefined;
    await answered();
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
    expect(text()).not.toContain('The path is the same');
  });

  it('resets one with no default when it is emptied', async () => {
    const { save, reset } = await draw({ note: 'mine' });
    await type(field('Note'), '');
    await leave();
    expect(save).not.toHaveBeenCalled();
    expect(reset).toHaveBeenCalledExactlyOnceWith(['note']);
  });
});

describe('a list of lines', () => {
  const targets = (more: object = {}) => ({
    type: 'object',
    properties: {
      targets: {
        type: 'array',
        title: 'Targets',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', readOnly: true },
            name: { type: 'string', title: 'Name' },
            command: { type: 'string', title: 'Command' },
          },
          required: ['id', 'name', 'command'],
        },
        ...more,
      },
    },
    required: ['targets'],
  });
  const two = [
    { id: 'a', name: 'Box', command: 'ssh box' },
    { id: 'b', name: 'Lab', command: 'ssh lab' },
  ];

  async function draw(lines: object[], more?: object) {
    const { changes, props } = await mountHeld(SchemaForm, { schema: targets(more), modelValue: { targets: lines } });
    return { changes, lines: () => (props.modelValue as { targets: Record<string, string>[] }).targets };
  }
  const cells = (group: string) => Array.from(byRole('group', group).querySelectorAll('input'));

  it('is written in place, and the line that is written in stays the one it is', async () => {
    const { lines } = await draw(two);
    const [name] = cells('Box');
    await type(name, 'Boxes');
    expect(lines()).toEqual([{ ...two[0], name: 'Boxes' }, two[1]]);
    expect(name.isConnected).toBe(true);
    expect(document.activeElement).toBe(name);
  });

  it('takes the next line with Enter, gives it an id, and waits for another', async () => {
    const { lines } = await draw(two);
    const [name, command] = cells('Add to Targets');
    await type(name, 'Pi');
    await type(command, 'ssh pi');
    await press('Enter');
    await answered();
    expect(lines()).toEqual([...two, { id: expect.stringMatching(/.+/), name: 'Pi', command: 'ssh pi' }]);
    expect(new Set(lines().map(({ id }) => id)).size).toBe(3);

    const [next] = cells('Add to Targets');
    expect(next.value).toBe('');
    expect(document.activeElement).toBe(next);
  });

  it('says what a line still needs, and doesn’t add it before', async () => {
    const { changes } = await draw(two);
    expect((byRole('button', 'Add to Targets') as HTMLButtonElement).disabled).toBe(true);
    await type(cells('Add to Targets')[0], 'Pi');
    await click('button', 'Add to Targets');
    expect(changes).toEqual([]);
    expect(text()).toContain('Write something here');
    expect(document.activeElement).toBe(cells('Add to Targets')[1]);
  });

  it('keeps a line that was written and not yet added when the page goes away', async () => {
    const { lines } = await draw([]);
    const [name, command] = cells('Add to Targets');
    await type(name, 'Pi');
    await type(command, 'ssh pi');
    unmountAll();
    expect(lines()).toMatchObject([{ name: 'Pi', command: 'ssh pi' }]);
  });

  it('goes on with the next line when one is taken away, and with the one to add after the last', async () => {
    const { lines } = await draw(two);
    await click('button', 'Remove Box');
    expect(lines()).toEqual([two[1]]);
    expect(document.activeElement).toBe(byRole('button', 'Remove Lab'));

    await click('button', 'Remove Lab');
    expect(lines()).toEqual([]);
    expect(document.activeElement).toBe(cells('Add to Targets')[0]);
  });

  it('keeps as many as the schema asks for', async () => {
    await draw([two[0]], { minItems: 1 });
    expect((byRole('button', 'Remove Box') as HTMLButtonElement).disabled).toBe(true);
  });

  it('is put in another order from the keyboard', async () => {
    const { lines } = await draw(two);
    byRole('button', 'Move Box').focus();
    await press('ArrowDown', { altKey: true });
    await answered();
    expect(lines()).toEqual([two[1], two[0]]);
    expect(document.activeElement).toBe(byRole('button', 'Move Box'));
  });
});

it('keeps values under the names they are given, each name once', async () => {
  const schema = {
    type: 'object',
    properties: { paths: { type: 'object', title: 'Paths', additionalProperties: { type: 'string', title: 'Path' } } },
    required: ['paths'],
  };
  const { props, changes } = await mountHeld(SchemaForm, { schema, modelValue: { paths: { git: '/usr/bin/git' } } as unknown });
  const [name, value] = byRole('group', 'Add to Paths').querySelectorAll('input');
  await type(name, 'git');
  await type(value, '/opt/node');
  await click('button', 'Add to Paths');
  expect(text()).toContain('This name is already there');
  expect(changes).toEqual([]);

  await type(name, 'node');
  await click('button', 'Add to Paths');
  expect(props.modelValue).toEqual({ paths: { git: '/usr/bin/git', node: '/opt/node' } });
  // Names in an object have no order to put them in
  expect(document.querySelector('[aria-label^="Move"]')).toBeNull();
});

it('only takes away the names that something else puts there, and goes on with the next', async () => {
  const schema = {
    type: 'object',
    properties: { trusted: { type: 'array', title: 'Trusted', description: 'Repositories', items: { type: 'string', readOnly: true } } },
    required: ['trusted'],
  };
  const { props } = await mountHeld(SchemaForm, { schema, modelValue: { trusted: ['/work/a', '/work/b', '/work/c'] } as unknown });
  expect(document.querySelector('input, label')).toBeNull();
  const list = document.querySelector('ul[aria-label="Trusted"]')!;
  expect(document.getElementById(list.getAttribute('aria-describedby')!)?.textContent).toBe('Repositories');
  await click('button', 'Remove /work/b');
  expect(props.modelValue).toEqual({ trusted: ['/work/a', '/work/c'] });
  expect(document.activeElement).toBe(byRole('button', 'Remove /work/c'));

  await click('button', 'Remove /work/c');
  expect(document.activeElement).toBe(byRole('button', 'Remove /work/a'));
  await click('button', 'Remove /work/a');
  expect(props.modelValue).toEqual({ trusted: [] });
  expect(document.activeElement!.textContent).toBe('None');
});

describe('the parts of a form', () => {
  const schema = {
    type: 'object',
    properties: {
      fetch: { type: 'boolean', title: 'Fetch by itself' },
      preview: { type: 'boolean', title: 'Preview tabs' },
      name: { type: 'string', title: 'Sign in as' },
    },
  };
  const layout = [
    { title: 'Git', fields: ['fetch'] },
    { title: 'Account', component: './account.vue', fields: ['name'] },
  ];
  const slots = { part: ({ component }: { component: string }) => h('p', `drawn by ${component}`) };

  it('are drawn under their titles, a component by the owner of the form', async () => {
    await mountHeld(SchemaForm, { schema, layout, modelValue: {} }, ['modelValue'], slots);
    const headings = Array.from(document.querySelectorAll('h3'), ({ textContent }) => textContent);
    expect(headings).toEqual(['Git', 'Account']);
    expect(text()).toContain('drawn by ./account.vue');
    expect(byRole('switch', 'Preview tabs')).toBeTruthy();
    expect(document.querySelector('input')).toBeNull();
  });

  it('are only those a search finds, its words marked', async () => {
    const { props } = await mountHeld(SchemaForm, { schema, layout, modelValue: {}, query: '' }, ['modelValue'], slots);
    props.query = 'fetch';
    await answered();
    expect(document.querySelectorAll('section')).toHaveLength(1);
    expect(document.querySelector('mark')!.textContent!.toLowerCase()).toBe('fetch');
  });

  it.each([
    ['a setting', 'by itself', ['Fetch by itself']],
    ['one in no part', 'tabs', ['Preview tabs']],
    ['a part, and not what is in it', 'git', ['Git']],
    ['a part that a component draws', 'account', ['Account']],
    ['a setting that it draws', 'sign in', ['Sign in as']],
    ['nothing', 'bookmarks', []],
  ])('are searched without being drawn, which answers %s by name', (_what, query, names) => {
    expect(foundInForm(query, schema, layout)).toEqual(names);
  });

  it('give way to what the owner says when a search finds none, and when there is none', async () => {
    const said = { ...slots, empty: () => 'Nothing to set' };
    const { props } = await mountHeld(SchemaForm, { schema, layout, modelValue: {}, query: '' }, ['modelValue'], said);
    expect(text()).not.toContain('Nothing to set');
    props.query = 'bookmarks';
    await answered();
    expect(text()).toBe('Nothing to set');
    Object.assign(props, { query: '', schema: { type: 'object' }, layout: undefined });
    await answered();
    expect(text()).toBe('Nothing to set');
  });
});
