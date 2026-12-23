// A page to draw a component in, used as a person uses it: what is on it is found by the role and the name a screen
// reader has for it, and a key goes to whatever has the focus. For a spec in jsdom (`// @vitest-environment jsdom`).
import { createApp, h, nextTick, reactive, type App, type Component } from 'vue';

const apps: App[] = [];

/** What jsdom leaves out of a browser and a component calls. Nothing is laid out there, so none of it has anything to do */
function fillInBrowser(): void {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  globalThis.CSS ??= { escape: (text: string) => text.replace(/[^\w-]/g, (letter) => `\\${letter}`) } as typeof CSS;
  const missing: Partial<Element> = {
    scrollIntoView() {},
    scrollTo() {},
    hasPointerCapture: () => false,
    setPointerCapture() {},
    releasePointerCapture() {},
  };
  for (const [name, method] of Object.entries(missing)) {
    if (!(name in Element.prototype)) Object.assign(Element.prototype, { [name]: method });
  }
}

/** The most turns a millisecond is waited for. One where the spec holds the clock still never comes */
const LONGEST_MS = 100_000;

/**
 * Lets the clock move on. Of an event as old as the listeners that hear it, Vue tells only the first, which a click in the
 * millisecond a component was drawn in is.
 */
async function nextMillisecond(): Promise<void> {
  const now = Date.now();
  for (let turn = 0; turn < LONGEST_MS && Date.now() === now; turn++) await nextTick();
}

/** Draws a component in the page. `props` is read on every render, so a reactive object changes what it is given. */
export async function mount(
  component: Component,
  props: Record<string, unknown> = {},
  slots: Record<string, (scope: never) => unknown> = {},
): Promise<HTMLElement> {
  fillInBrowser();
  const root = document.body.appendChild(document.createElement('div'));
  const app = createApp({ render: () => h(component, { ...props }, slots) });
  apps.push(app);
  app.mount(root);
  await nextTick();
  await nextMillisecond();
  return root;
}

/**
 * Draws a component whose models are held for it, as a parent with `v-model` does: `changes` has each new value of one,
 * by its name, in the order they came, and the component is given it back.
 */
export async function mountHeld<P extends Record<string, unknown>>(
  component: Component,
  given: P,
  models: readonly (keyof P & string)[] = ['modelValue'],
  slots: Record<string, (scope: never) => unknown> = {},
): Promise<{ root: HTMLElement; props: P & Record<string, unknown>; changes: [model: string, value: unknown][] }> {
  const changes: [model: string, value: unknown][] = [];
  const props = reactive<Record<string, unknown>>({ ...given });
  for (const model of models) {
    props[`onUpdate:${model}`] = (value: unknown) => {
      changes.push([model, value]);
      props[model] = value;
    };
  }
  const root = await mount(component, props, slots);
  return { root, props: props as P & Record<string, unknown>, changes };
}

/** Takes away every component that was drawn, and what it left in the page. A spec does it after each test */
export function unmountAll(): void {
  for (const app of apps.splice(0)) app.unmount();
  document.body.replaceChildren();
}

/**
 * Presses a key on whatever has the focus, and answers whether the browser would still act on it. It does what Chromium
 * does with one that jsdom doesn't: Enter and Space click a button, with Shift when it is held, and not with Cmd or Ctrl.
 */
export async function press(
  key: string,
  modifiers: Pick<KeyboardEventInit, 'altKey' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'repeat'> = {},
): Promise<boolean> {
  await nextMillisecond();
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers });
  const target = document.activeElement ?? document.body;
  target.dispatchEvent(event);
  const isClick = (key === 'Enter' || key === ' ') && !modifiers.metaKey && !modifiers.ctrlKey;
  if (!event.defaultPrevented && isClick && target instanceof HTMLButtonElement) {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: modifiers.shiftKey }));
  }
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
  spinbutton: 'input[type="number"]',
  slider: 'input[type="range"]',
  combobox: 'select',
  link: 'a[href]',
  heading: 'h1, h2, h3, h4, h5, h6',
};

/** What a screen reader calls an element: what names it from elsewhere, its `aria-label`, its label's text or its own */
function nameOf(element: Element): string | null | undefined {
  // As a browser has it: what names nothing on the page is passed over
  const named = (element.getAttribute('aria-labelledby') ?? '').split(/\s+/).flatMap((id) => document.getElementById(id) ?? []);
  if (named.length > 0) return named.map((by) => by.getAttribute('aria-label') ?? by.textContent.trim()).join(' ');
  return (
    element.getAttribute('aria-label')
    ?? (element as HTMLInputElement).labels?.[0]?.textContent?.trim()
    ?? (element.textContent?.trim() || element.getAttribute('title'))
  );
}

/** The element a screen reader finds by its role and its name */
export function byRole(role: string, name: string): HTMLElement {
  const selector = [`[role="${role}"]`, ...(role in OF_ROLE ? [`:is(${OF_ROLE[role]}):not([role])`] : [])].join();
  const found = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter((element) => nameOf(element) === name);
  if (found.length !== 1) throw new Error(`${found.length} elements have the role ${role} and the name "${name}"`);
  return found[0]!;
}
