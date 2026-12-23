// A page to draw a component in, used from the keyboard. The frontend specs' own: a component is mounted as the app
// mounts one, and keys go to whatever has the focus.
import { createApp, h, nextTick, type App, type Component } from 'vue';

const apps: App[] = [];

/** Draws a component in the page. `props` is read on every render, so a reactive object changes what it is given. */
export async function mount(component: Component, props: Record<string, unknown> = {}, install?: (app: App) => void): Promise<void> {
  const app = createApp({ render: () => h(component, { ...props }) });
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

/** Presses a key on whatever has the focus. jsdom presses no button on Enter or Space, as a browser does. */
export async function press(key: string, modifiers: KeyboardEventInit = {}): Promise<void> {
  await nextMillisecond();
  const target = document.activeElement ?? document.body;
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers });
  target.dispatchEvent(event);
  if (!event.defaultPrevented && (key === 'Enter' || key === ' ') && target instanceof HTMLButtonElement) target.click();
  await nextTick();
  await nextTick();
}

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
