// A page to draw a component in, used from the keyboard. The frontend specs' own: a component is mounted as the app
// mounts one, and keys go to whatever has the focus.
import { createApp, h, nextTick, type App, type Component } from 'vue';
import { useGestureKeys } from '@apackdev/ui/composables/useGestureKeys';

const apps: App[] = [];

/**
 * Draws a component in the page. `props` is read on every render, so a reactive object changes what it is given. The
 * first one is the window's root, which has the keys the app's own root gives every window.
 */
export async function mount(component: Component, props: Record<string, unknown> = {}, install?: (app: App) => void): Promise<void> {
  const isRoot = apps.length === 0;
  const app = createApp({
    setup: () => {
      if (isRoot) useGestureKeys();
    },
    render: () => h(component, { ...props }),
  });
  apps.push(app);
  install?.(app);
  app.mount(document.body.appendChild(document.createElement('div')));
  await nextTick();
}

export function unmountAll(): void {
  for (const app of apps.splice(0)) app.unmount();
  document.body.replaceChildren();
}

/**
 * Lets the clock move on. Vue ignores an event as old as the listener that hears it, which a key pressed in the
 * millisecond a component was drawn in is.
 */
async function nextMillisecond(): Promise<void> {
  const now = Date.now();
  while (Date.now() === now) await nextTick();
}

/**
 * Presses a key on whatever has the focus, and does what Chromium does with it that jsdom doesn't: a button is clicked
 * on Enter and Space, with Shift when it is held and not at all with Cmd or Ctrl. Answers whether the page took the key.
 */
export async function press(key: string, modifiers: KeyboardEventInit = {}): Promise<boolean> {
  await nextMillisecond();
  const target = document.activeElement ?? document.body;
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers });
  target.dispatchEvent(event);
  const clicks = (key === 'Enter' || key === ' ') && !modifiers.metaKey && !modifiers.ctrlKey;
  if (!event.defaultPrevented && clicks && target instanceof HTMLButtonElement) {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: modifiers.shiftKey }));
  }
  await nextTick();
  await nextTick();
  return event.defaultPrevented;
}

/** Presses Shift+F10, for which Chromium asks for a menu itself everywhere but on a Mac */
export async function pressMenuKey(): Promise<void> {
  const target = document.activeElement ?? document.body;
  if (await press('F10', { shiftKey: true })) return;
  target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await nextTick();
  await nextTick();
}

/** What has the focus, by what it says. Elements that differ are compared by printing the whole page */
export const focused = () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim();

/** What a screen reader was last told */
export const announced = () => document.querySelector('[data-announcements]')?.textContent;

/** The one button a screen reader calls `name`: by its `aria-label`, its text, or its title when it has neither */
export function button(name: string): HTMLButtonElement {
  const nameOf = (element: Element) => element.getAttribute('aria-label') ?? (element.textContent?.trim() || element.getAttribute('title'));
  const found = Array.from(document.querySelectorAll('button')).filter((element) => nameOf(element) === name);
  if (found.length !== 1) throw new Error(`${found.length} buttons named "${name}"`);
  return found[0];
}

/** The input a screen reader calls `name` */
export function input(name: string): HTMLInputElement {
  const found = Array.from(document.querySelectorAll('input')).filter((element) => element.getAttribute('aria-label') === name);
  if (found.length !== 1) throw new Error(`${found.length} inputs named "${name}"`);
  return found[0];
}
