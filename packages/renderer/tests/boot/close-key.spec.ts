// The key that closes a popout, which everything the popout shows has first
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { closeOnItsKey } from '@/boot/close-key';

const close = vi.fn();
let field: HTMLElement;
let gone: AbortController;

beforeAll(closeOnItsKey);
beforeEach(() => {
  close.mockClear();
  vi.stubGlobal('electronAPI', { windowControls: { close } });
  on('MacIntel');
  gone = new AbortController();
  field = document.body.appendChild(document.createElement('input'));
});
afterEach(() => {
  gone.abort();
  field.remove();
  vi.unstubAllGlobals();
});

const on = (platform: string) => vi.stubGlobal('navigator', { platform });

/** Presses W in the field, with ⌘ held unless `keys` says otherwise */
const press = (keys: KeyboardEventInit = {}) =>
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', metaKey: true, bubbles: true, cancelable: true, ...keys }));

/** What a surface does with the key until its case is over */
const hear = (target: EventTarget, act: (event: Event) => void) => target.addEventListener('keydown', act, { signal: gone.signal });

it('closes the window when nothing in it has a use for the key', () => {
  press();
  expect(close).toHaveBeenCalledOnce();
});

it('is Ctrl+W where there is no ⌘, and only there', () => {
  press({ metaKey: false, ctrlKey: true });
  expect(close).not.toHaveBeenCalled();
  on('Win32');
  press({ metaKey: false, ctrlKey: true });
  expect(close).toHaveBeenCalledOnce();
});

it.each<[string, KeyboardEventInit]>([
  ['W by itself', { metaKey: false }],
  ['⇧⌘W', { shiftKey: true }],
  ['another key', { key: 'q', code: 'KeyQ' }],
  ['a press that is held', { repeat: true }],
])('is not %s', (_what, keys) => {
  press(keys);
  expect(close).not.toHaveBeenCalled();
});

it('leaves the window alone when a surface used the key, wherever in the window it listens and since whenever', () => {
  const used = (event: Event) => event.preventDefault();
  hear(field, used);
  press();
  gone.abort();
  gone = new AbortController();
  // As a surface that is drawn again does, long after the window began to listen
  hear(window, used);
  press();
  expect(close).not.toHaveBeenCalled();
});

it('leaves it alone when the key was kept from the rest of the window, and closes it by the next press nobody keeps', () => {
  hear(field, (event) => event.stopPropagation());
  press();
  press({ key: 'x', code: 'KeyX' });
  expect(close).not.toHaveBeenCalled();
  gone.abort();
  press();
  expect(close).toHaveBeenCalledOnce();
});
