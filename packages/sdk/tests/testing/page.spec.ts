// @vitest-environment jsdom
// The page a component's spec draws it in, which has to do what a browser does where jsdom doesn't
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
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

describe('what was drawn a moment ago', () => {
  // The clock stands still, as it does for a machine that draws and clicks within one millisecond. That what is new hears it
  // all the same is what every suite sets up (`vitest-fresh-listeners.ts`)
  beforeEach(() => void vi.spyOn(Date, 'now').mockReturnValue(5));

  it('hears a click with every listener there is, at once and after a change', async () => {
    const heard: string[] = [];
    const listen = (who: string) => () => void heard.push(who);
    const isMore = ref(false);
    const button = (name: string) => h('button', { onClickCapture: listen(`${name} first`), onClick: listen(name) }, name);
    await mount(() => h('div', { onClick: listen('around') }, [button('One'), isMore.value && button('Two')]));
    byRole('button', 'One').click();
    expect(heard.splice(0)).toEqual(['One first', 'One', 'around']);

    isMore.value = true;
    await nextTick();
    byRole('button', 'Two').click();
    expect(heard).toEqual(['Two first', 'Two', 'around']);
  });

  it('hears a key', async () => {
    const heard: string[] = [];
    await mount(() =>
      h('div', { onKeydown: () => void heard.push('around') }, h('button', { onKeydown: () => void heard.push('it') }, 'Go')),
    );
    byRole('button', 'Go').focus();
    await press('a');
    expect(heard).toEqual(['it', 'around']);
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
