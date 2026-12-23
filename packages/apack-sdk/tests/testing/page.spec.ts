// @vitest-environment jsdom
// The page a component's spec draws it in, which has to do what a browser does where jsdom doesn't
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { byRole, mount, mountHeld, press, unmountAll } from '../../src/testing/fe.ts';

afterEach(() => {
  unmountAll();
  vi.restoreAllMocks();
});

const Counter = defineComponent({
  props: { modelValue: { type: Number, required: true } },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const add = ({ shiftKey }: MouseEvent) => emit('update:modelValue', props.modelValue + (shiftKey ? 10 : 1));
    return () => h('button', { 'aria-label': 'Add', 'onClick': add }, String(props.modelValue));
  },
});

it('holds what a component changes, as its parent does', async () => {
  const { props, changes } = await mountHeld(Counter, { modelValue: 1 });
  byRole('button', 'Add').click();
  await nextTick();
  byRole('button', 'Add').click();
  await nextTick();
  expect(changes).toEqual([
    ['modelValue', 2],
    ['modelValue', 3],
  ]);
  props.modelValue = 7;
  await nextTick();
  expect(byRole('button', 'Add').textContent).toBe('7');
});

describe('a click as soon as it is drawn', () => {
  const heard: string[] = [];
  const Button = () => h('div', { onClick: () => heard.push('around') }, h('button', { onClick: () => heard.push('it') }, 'Go'));
  afterEach(() => heard.splice(0));

  it('is heard by all that listen, on a machine fast enough to draw it within the millisecond', async () => {
    let reads = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => Math.floor(reads++ / 100));
    await mount(Button);
    byRole('button', 'Go').click();
    expect(heard).toEqual(['it', 'around']);
  });

  it('is not waited for where the spec holds the clock still', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(5);
    await mount(Button);
    byRole('button', 'Go').click();
    expect(heard).toContain('it');
  });
});

describe('a key on a button', () => {
  it.each([
    ['Enter', {}, [['modelValue', 1]]],
    [' ', { shiftKey: true }, [['modelValue', 10]]],
    ['Enter', { metaKey: true }, []],
    ['k', {}, []],
  ])('%j with %j does what the browser does', async (key, modifiers, changes) => {
    const held = await mountHeld(Counter, { modelValue: 0 });
    byRole('button', 'Add').focus();
    await press(key, modifiers);
    expect(held.changes).toEqual(changes);
  });

  it('is only a key once the page has taken it, and says which it was', async () => {
    const held = await mountHeld(Counter, { modelValue: 0 });
    byRole('button', 'Add').focus();
    expect(await press('Enter')).toBe(true);
    byRole('button', 'Add').addEventListener('keydown', (event) => event.preventDefault());
    expect(await press('Enter')).toBe(false);
    expect(held.changes).toHaveLength(1);
  });
});

it('finds an element by the name a screen reader has for it, and only where there is one', async () => {
  const Fields = () => [
    h('label', { for: 'port' }, 'Port'),
    h('input', { id: 'port' }),
    h('button', 'Save'),
    h('button', { 'aria-label': 'Save' }, 'x'),
    h('section', { 'role': 'region', 'aria-labelledby': 'proxy' }, h('h3', { id: 'proxy' }, 'Proxy')),
    h('button', { 'id': 'more', 'aria-label': 'More' }, '…'),
    h('ul', { 'role': 'menu', 'aria-labelledby': 'more' }),
    h('ul', { 'role': 'menu', 'aria-labelledby': '', 'aria-label': 'Image' }),
  ];
  await mount(Fields);
  expect(byRole('textbox', 'Port').id).toBe('port');
  expect(byRole('region', 'Proxy').tagName).toBe('SECTION');
  expect(byRole('heading', 'Proxy').id).toBe('proxy');
  expect(byRole('menu', 'More').tagName).toBe('UL');
  expect(byRole('menu', 'Image').tagName).toBe('UL');
  expect(() => byRole('button', 'Save')).toThrow('2 elements have the role button and the name "Save"');
  expect(() => byRole('button', 'Port')).toThrow('0 elements have the role button and the name "Port"');
});

it('takes away what was drawn, and what it put in the page', async () => {
  await mount(() => h('p', 'here'));
  document.body.append(document.createElement('dialog'));
  unmountAll();
  expect(document.body.childElementCount).toBe(0);
});
