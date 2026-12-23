import { createApp, h, nextTick, type App, type Component } from 'vue';

const apps: App[] = [];

/** Draws a component in the page. `props` is read on every render, so a reactive object changes what it is given. */
export async function mount(
  component: Component,
  props: Record<string, unknown> = {},
  slots: Record<string, (scope: never) => unknown> = {},
): Promise<HTMLElement> {
  const root = document.body.appendChild(document.createElement('div'));
  const app = createApp({ render: () => h(component, { ...props }, slots) });
  apps.push(app);
  app.mount(root);
  await nextTick();
  return root;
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

/** Presses a key on whatever has the focus, and answers whether the browser would still act on it */
export async function press(
  key: string,
  modifiers: Pick<KeyboardEventInit, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'repeat'> = {},
): Promise<boolean> {
  await nextMillisecond();
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers });
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(event);
  // jsdom presses no button on Enter or Space, which is what a browser does unless the keydown was taken
  if (!event.defaultPrevented && (key === 'Enter' || key === ' ') && target instanceof HTMLButtonElement) target.click();
  await nextTick();
  await nextTick();
  return !event.defaultPrevented;
}

/** The element a screen reader finds by its role and name, name being its `aria-label`, its label's text or its own */
export function byRole(role: string, name: string): HTMLElement {
  const nameOf = (element: Element) =>
    element.getAttribute('aria-label')
    ?? (element as HTMLInputElement).labels?.[0]?.textContent?.trim()
    ?? (element.textContent?.trim() || element.getAttribute('title'));
  const selector = role === 'button' ? 'button:not([role]), [role="button"]' : `[role="${role}"]`;
  const found = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter((element) => nameOf(element) === name);
  if (found.length !== 1) throw new Error(`${found.length} ${role}s named "${name}"`);
  return found[0];
}
