// @vitest-environment jsdom
// The fields of a form: how each is named and described, what it answers, and what it does with a value it isn't given
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick, ref } from 'vue';
import { byRole, mount, mountHeld, press, unmountAll } from '@apackdev/sdk/testing/fe';
import Checkbox from '../../src/design/Checkbox.vue';
import NumberField from '../../src/design/NumberField.vue';
import SearchBox from '../../src/design/SearchBox.vue';
import Segmented from '../../src/design/Segmented.vue';
import Slider from '../../src/design/Slider.vue';
import Switch from '../../src/design/Switch.vue';
import TextArea from '../../src/design/TextArea.vue';
import TextField from '../../src/design/TextField.vue';

afterEach(unmountAll);

const control = () => document.querySelector<HTMLInputElement>('input, textarea, [role="switch"], [role="radiogroup"]')!;

function type(element: HTMLInputElement | HTMLTextAreaElement, text: string) {
  element.value = text;
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

const description = (element: Element) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ');

describe.each([
  { name: 'TextField', component: TextField, value: { modelValue: '' } },
  { name: 'TextArea', component: TextArea, value: { modelValue: '' } },
  { name: 'NumberField', component: NumberField, value: { modelValue: 1 } },
  { name: 'Slider', component: Slider, value: { modelValue: 1, min: 0, max: 2 } },
  { name: 'Switch', component: Switch, value: { modelValue: false } },
  { name: 'Checkbox', component: Checkbox, value: { modelValue: false } },
])('$name', ({ component, value }) => {
  it('is named by its label, which a press on it reaches', async () => {
    await mount(component, { ...value, label: 'Port' });
    expect(control().labels![0].textContent!.trim()).toBe('Port');
  });

  it('keeps its name when the label is not drawn', async () => {
    await mount(component, { ...value, label: 'Port', hideLabel: true });
    expect(document.querySelector('label')).toBeNull();
    expect(control().getAttribute('aria-label')).toBe('Port');
  });

  it('is described by its hint, and by what is wrong in place of it', async () => {
    const { props } = await mountHeld(component, {
      ...value,
      label: 'Port',
      hint: 'Between 1 and 65535',
      error: undefined as string | undefined,
    });
    expect(description(control())).toBe('Between 1 and 65535');
    expect(control().hasAttribute('aria-invalid')).toBe(false);

    props.error = 'Another app listens there';
    await nextTick();
    expect(description(control())).toBe('Another app listens there');
    expect(control().getAttribute('aria-invalid')).toBe('true');
  });

  it('gives its control the attributes and listeners it is given', async () => {
    const focused = vi.fn();
    await mount(component, { ...value, 'label': 'Port', 'data-testid': 'port', 'onFocus': focused });
    const element = document.querySelector<HTMLElement>('[data-testid="port"]')!;
    expect(element).toBe(control());
    element.focus();
    expect(focused).toHaveBeenCalledOnce();
  });

  it('is disabled with its control', async () => {
    await mount(component, { ...value, label: 'Port', disabled: true });
    expect(control().disabled).toBe(true);
  });
});

it.each([TextField, TextArea])('chooses a part of a text, or puts the cursor in it', async (component) => {
  const field = ref<{ select(from?: number, to?: number): void }>();
  await mount({ render: () => h(component, { ref: field, modelValue: 'plan.md', label: 'Name' }) });
  const chosen = (...place: number[]) => {
    field.value!.select(...place);
    return [control().selectionStart, control().selectionEnd];
  };
  expect([chosen(), chosen(0, 4), chosen(7)]).toEqual([
    [0, 7],
    [0, 4],
    [7, 7],
  ]);
});

it('says each change of a text', async () => {
  const { changes } = await mountHeld(TextField, { modelValue: 'a', label: 'Name' });
  type(control(), 'ab');
  expect(changes).toEqual([['modelValue', 'ab']]);
});

describe('a number', () => {
  it('is a number, and nothing when it is emptied', async () => {
    const { changes } = await mountHeld(NumberField, { modelValue: 5 as number | undefined, label: 'Size' });
    type(control(), '12.5');
    type(control(), '');
    expect(changes).toEqual([
      ['modelValue', 12.5],
      ['modelValue', undefined],
    ]);
  });

  it('is left as it was written while it is the same number', async () => {
    const { props } = await mountHeld(NumberField, { modelValue: 1 as number | undefined, label: 'Size' });
    type(control(), '1.0');
    await nextTick();
    expect(control().value).toBe('1.0');

    props.modelValue = 7;
    await nextTick();
    expect(control().value).toBe('7');
  });
});

describe('a search', () => {
  it('is emptied by Escape, which is then left to what is around it', async () => {
    const around = vi.fn();
    document.body.addEventListener('keydown', around);
    const { changes } = await mountHeld(SearchBox, { modelValue: 'note', label: 'Search notes' });
    byRole('searchbox', 'Search notes').focus();

    await press('Escape');
    expect(changes).toEqual([['modelValue', '']]);
    expect(around).not.toHaveBeenCalled();
    await press('Escape');
    expect(around).toHaveBeenCalledOnce();
    document.body.removeEventListener('keydown', around);
  });

  it('is emptied by its button, and has the focus again', async () => {
    const { changes } = await mountHeld(SearchBox, { modelValue: 'note' });
    byRole('button', 'Clear search').click();
    await nextTick();
    expect(changes).toEqual([['modelValue', '']]);
    expect(document.activeElement).toBe(byRole('searchbox', 'Search'));
    expect(document.querySelector('button')).toBeNull();
  });
});

it('has the class it is given on the box around it, and all else on what is written in', async () => {
  await mount(SearchBox, { 'modelValue': 'note', 'class': 'mine', 'style': { order: 2 }, 'data-testid': 'search' });
  const input = byRole('searchbox', 'Search');
  expect([input.dataset.testid, input.classList.contains('mine'), input.style.order]).toEqual(['search', false, '']);
  const box = document.querySelector<HTMLElement>('.mine')!;
  expect([box.contains(input), box.style.order]).toEqual([true, '2']);
});

describe('a switch and a checkbox', () => {
  it.each([
    { name: 'Switch', component: Switch, isOn: (element: HTMLInputElement) => element.getAttribute('aria-checked') === 'true' },
    { name: 'Checkbox', component: Checkbox, isOn: (element: HTMLInputElement) => element.checked },
  ])('$name shows what it is given, and not a press that was refused', async ({ component, isOn }) => {
    const refused = vi.fn();
    await mount(component, { 'modelValue': false, 'label': 'Sounds', 'onUpdate:modelValue': refused });
    control().click();
    await nextTick();
    expect(refused).toHaveBeenCalledExactlyOnceWith(true);
    expect(isOn(control())).toBe(false);
  });

  it('is half chosen until a press chooses all of it', async () => {
    const { props, changes } = await mountHeld(Checkbox, { modelValue: false, indeterminate: true, label: 'All files' });
    expect(control().indeterminate).toBe(true);
    control().click();
    await nextTick();
    expect(changes).toEqual([['modelValue', true]]);

    props.indeterminate = false;
    await nextTick();
    expect([control().checked, control().indeterminate]).toEqual([true, false]);
  });
});

it('reads a slider out with its unit', async () => {
  const { changes } = await mountHeld(Slider, { modelValue: 13, min: 8, max: 24, unit: 'px', label: 'Text size' });
  expect(control().getAttribute('aria-valuetext')).toBe('13 px');
  type(control(), '16');
  await nextTick();
  expect(changes).toEqual([['modelValue', 16]]);
  expect(document.querySelector('output')!.textContent).toBe('16 px');
  unmountAll();

  await mount(Slider, { modelValue: 50, min: 0, max: 100, unit: '%', label: 'Width' });
  expect(control().getAttribute('aria-valuetext')).toBe('50%');
});

it('reads a slider out as its caller writes what it stands at', async () => {
  const format = (seconds: number) => `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  await mountHeld(Slider, { modelValue: 90, min: 0, max: 600, label: 'Length', format });
  expect(control().getAttribute('aria-valuetext')).toBe('1 min 30 s');
  type(control(), '125');
  await nextTick();
  expect(document.querySelector('output')!.textContent).toBe('2 min 5 s');
});

describe('a segmented choice', () => {
  const options = [
    { value: 'system', label: 'System' },
    { value: 'dark', label: 'Dark' },
    { value: 'light', label: 'Light', disabled: true },
  ];
  const radio = (name: string) =>
    [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find((input) => input.labels![0].textContent!.trim() === name)!;

  it('is one choice of a named set', async () => {
    const { changes } = await mountHeld(Segmented, { modelValue: 'dark', options, label: 'Appearance', hint: 'How the app looks' });
    const group = byRole('radiogroup', 'Appearance');
    expect(description(group)).toBe('How the app looks');
    expect(options.map(({ label }) => radio(label).checked)).toEqual([false, true, false]);
    // The browser moves along radio buttons of one name with the arrows
    expect(new Set(options.map(({ label }) => radio(label).name)).size).toBe(1);

    radio('System').click();
    expect(changes).toEqual([['modelValue', 'system']]);
    expect(radio('Light').disabled).toBe(true);
  });
});
