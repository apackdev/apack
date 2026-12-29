// @vitest-environment jsdom
// Buttons that are at work, a row that is pressed, and the words that explain a button
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick, reactive } from 'vue';
import { Plus } from 'lucide-vue-next';
import { byRole, fakePrompts, mount, press, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import Button from '../../src/design/Button.vue';
import CopyButton from '../../src/design/CopyButton.vue';
import IconButton from '../../src/design/IconButton.vue';
import RowButton from '../../src/design/RowButton.vue';
import Tooltip from '../../src/design/Tooltip.vue';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
});
afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

const tooltip = () => document.querySelector('[role="tooltip"]')?.textContent;

function point(element: Element, type: 'pointerenter' | 'pointermove' | 'pointerleave' | 'pointerdown') {
  element.dispatchEvent(new PointerEvent(type, { bubbles: type === 'pointermove' || type === 'pointerdown', pointerType: 'mouse' }));
}

async function wait(ms: number) {
  vi.advanceTimersByTime(ms);
  await nextTick();
}

it('takes no press while its work goes on, and keeps the focus', async () => {
  const pressed = vi.fn();
  const props = reactive({ loading: false, onClick: pressed });
  await mount(Button, props, { default: () => 'Save' });
  const button = byRole('button', 'Save');
  button.focus();
  await press('Enter');
  expect(pressed).toHaveBeenCalledOnce();

  props.loading = true;
  await nextTick();
  await press('Enter');
  button.click();
  expect(pressed).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute('aria-busy')).toBe('true');
});

it('does not send the form it is in while its work goes on', async () => {
  const sent = vi.fn((event: Event) => event.preventDefault());
  const form = document.body.appendChild(document.createElement('form'));
  form.addEventListener('submit', sent);
  const props = reactive({ type: 'submit', loading: true });
  form.append(await mount(Button, props, { default: () => 'Send' }));

  byRole('button', 'Send').click();
  expect(sent).not.toHaveBeenCalled();
  props.loading = false;
  await nextTick();
  byRole('button', 'Send').click();
  expect(sent).toHaveBeenCalledOnce();
});

it('is a row that says it is the one that is open, and what stands at its end', async () => {
  const props = reactive({ current: false });
  await mount(RowButton, props, { default: () => 'Groceries', after: () => '3 pages' });
  const row = byRole('button', 'Groceries3 pages');
  expect(row.hasAttribute('aria-current')).toBe(false);
  props.current = true;
  await nextTick();
  expect(row.getAttribute('aria-current')).toBe('true');
});

it('says that what it leads to is what is open', async () => {
  const props = reactive({ icon: Plus, label: 'Threads', current: true });
  await mount(IconButton, props);
  expect(byRole('button', 'Threads').getAttribute('aria-current')).toBe('page');
  props.current = false;
  await nextTick();
  expect(byRole('button', 'Threads').hasAttribute('aria-current')).toBe(false);
});

it('is named by its label, which it shows once the pointer has rested on it', async () => {
  await mount(IconButton, { icon: Plus, label: 'New note' });
  const button = byRole('button', 'New note');

  point(button, 'pointermove');
  await wait(400);
  expect(tooltip()).toBeUndefined();
  await wait(200);
  expect(tooltip()).toBe('New note');

  point(button, 'pointerleave');
  await nextTick();
  expect(tooltip()).toBeUndefined();
});

it('shows the next tooltip at once', async () => {
  await mount(IconButton, { icon: Plus, label: 'First' });
  await mount(IconButton, { icon: Plus, label: 'Second' });
  point(byRole('button', 'First'), 'pointermove');
  await wait(600);
  point(byRole('button', 'First'), 'pointerleave');
  point(byRole('button', 'Second'), 'pointermove');
  await wait(0);
  expect(tooltip()).toBe('Second');
});

it('explains what the keyboard has reached, until a key is pressed', async () => {
  const pressed = vi.fn();
  await mount(IconButton, { icon: Plus, label: 'New note', onClick: pressed });
  await press('Tab');
  byRole('button', 'New note').focus();
  await wait(600);
  expect(tooltip()).toBe('New note');

  await press('Enter');
  expect(tooltip()).toBeUndefined();
  expect(pressed).toHaveBeenCalledOnce();
});

it('hides on a press, before it was shown too, and stays away until the pointer comes back', async () => {
  await mount(IconButton, { icon: Plus, label: 'New note' });
  const button = byRole('button', 'New note');
  point(button, 'pointermove');
  await wait(100);
  point(button, 'pointerdown');
  await wait(1000);
  expect(tooltip()).toBeUndefined();

  // What it opened is over it, and goes away from over the pointer, which nobody moved
  point(button, 'pointerleave');
  point(button, 'pointerenter');
  await wait(1000);
  expect(tooltip()).toBeUndefined();
  point(button, 'pointermove');
  await wait(600);
  expect(tooltip()).toBe('New note');
});

it('says whether it is on, and what keys do the same', async () => {
  const props = reactive({ icon: Plus, label: 'Bold', pressed: false, shortcut: 'cmd+b' });
  await mount(IconButton, props);
  const button = byRole('button', 'Bold');
  expect(button.getAttribute('aria-pressed')).toBe('false');
  expect(button.getAttribute('aria-keyshortcuts')).toBe('Control+B');
  props.pressed = true;
  await nextTick();
  expect(button.getAttribute('aria-pressed')).toBe('true');
});

it('has no pressed state when it only does something', async () => {
  await mount(IconButton, { icon: Plus, label: 'New note' });
  expect(byRole('button', 'New note').hasAttribute('aria-pressed')).toBe(false);
});

it('describes the element it is given, and shows the same words', async () => {
  await mount(Tooltip, { text: 'Saved a minute ago' }, { default: () => h('button', { type: 'button' }, 'Status') });
  const button = byRole('button', 'Status');
  expect(button.getAttribute('aria-description')).toBe('Saved a minute ago');
  point(button, 'pointermove');
  await wait(600);
  expect(tooltip()).toBe('Saved a minute ago');
});

it('describes nothing twice, and nothing when there is nothing to say', async () => {
  await mount(Tooltip, { text: 'A long name', repeats: true }, { default: () => h('button', { type: 'button' }, 'A long name') });
  expect(byRole('button', 'A long name').hasAttribute('aria-description')).toBe(false);
  unmountAll();

  await mount(Tooltip, { text: 'Why', disabled: true }, { default: () => h('button', { type: 'button' }, 'Send') });
  const button = byRole('button', 'Send');
  expect(button.hasAttribute('aria-description')).toBe(false);
  point(button, 'pointermove');
  await wait(600);
  expect(tooltip()).toBeUndefined();
});

describe('the copy button', () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();
  const prompts = fakePrompts();
  let stop: () => void;
  beforeEach(() => {
    stop = startFeTestRuntime({ prompts });
    writeText.mockReset().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });
  afterEach(() => stop());

  const announced = () => document.querySelector('[data-announcements]')?.textContent;

  it('says that it has copied, and for a while only', async () => {
    await mount(CopyButton, { text: () => 'a path', label: 'Copy the path' });
    const button = byRole('button', 'Copy the path');
    button.focus();
    await press('Enter');
    expect(writeText).toHaveBeenCalledExactlyOnceWith('a path');
    expect(announced()).toBe('Copied');

    await wait(1500);
    await press('Enter');
    await wait(1500);
    expect(byRole('button', 'Copied')).toBe(button);
    await wait(1000);
    expect(byRole('button', 'Copy the path')).toBe(button);
  });

  it('tells the person when nothing was copied', async () => {
    writeText.mockRejectedValue(new Error('The page has not the focus'));
    await mount(CopyButton, { text: 'a path' });
    byRole('button', 'Copy').focus();
    await press('Enter');
    expect(byRole('button', 'Copy')).toBeTruthy();
    expect(prompts.notices).toEqual([{ kind: 'error', title: "Couldn't copy", text: 'The page has not the focus' }]);
  });
});
