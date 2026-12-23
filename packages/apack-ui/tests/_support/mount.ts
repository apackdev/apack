import { createApp, h, nextTick, reactive, type App, type Component } from 'vue';
import { vi } from 'vitest';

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

/**
 * Draws a component whose models are held for it, as a parent with `v-model` does: `changed` hears each new value of
 * one, by its name, and the component is given it back.
 */
export async function mountHeld<P extends Record<string, unknown>>(
  component: Component,
  given: P,
  models: readonly (keyof P & string)[] = ['modelValue'],
  slots: Record<string, (scope: never) => unknown> = {},
) {
  const changed = vi.fn<(model: string, value: unknown) => void>();
  const props = reactive<Record<string, unknown>>({ ...given });
  for (const model of models) {
    props[`onUpdate:${model}`] = (value: unknown) => {
      changed(model, value);
      props[model] = value;
    };
  }
  const root = await mount(component, props, slots);
  return { root, props: props as P & Record<string, unknown>, changed };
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

/**
 * Waits out what a component leaves for a moment later: what opens takes the focus, and what closes gives it back, in a
 * few timers that each start the next. Turns are counted rather than time, which a busy machine takes more of.
 */
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 8; turn++) await new Promise((resolve) => setTimeout(resolve));
}

/** The elements that have a role without saying so */
const OF_ROLE: Record<string, string> = {
  button: 'button',
  textbox: 'input:not([type]), input[type="text"], textarea',
  searchbox: 'input[type="search"]',
  checkbox: 'input[type="checkbox"]',
  radio: 'input[type="radio"]',
};

/** The element a screen reader finds by its role and name, name being its `aria-label`, its label's text or its own */
export function byRole(role: string, name: string): HTMLElement {
  const nameOf = (element: Element) =>
    element.getAttribute('aria-label')
    ?? (element as HTMLInputElement).labels?.[0]?.textContent?.trim()
    ?? (element.textContent?.trim() || element.getAttribute('title'));
  const selector = [`[role="${role}"]`, ...(role in OF_ROLE ? [`:is(${OF_ROLE[role]}):not([role])`] : [])].join();
  const found = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter((element) => nameOf(element) === name);
  if (found.length !== 1) throw new Error(`${found.length} ${role}s named "${name}"`);
  return found[0];
}
