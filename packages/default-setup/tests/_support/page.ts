// A page to draw a component in, used from the keyboard. The frontend specs' own, over the one every package has
// (`@apackdev/sdk/testing/fe`): it is a window, whose root has the keys the app's own root gives each.
import { getCurrentInstance, h, nextTick, type App, type Component } from 'vue';
import { mount as draw, press as pressKey, unmountAll as takeAway } from '@apackdev/sdk/testing/fe';
import { useGestureKeys } from '@apackdev/ui/composables/useGestureKeys';

let drawn = 0;

/**
 * Draws a component in the page. `props` is read on every render, so a reactive object changes what it is given. The
 * first one is the window's root.
 */
export async function mount(component: Component, props: Record<string, unknown> = {}, install?: (app: App) => void): Promise<void> {
  const isRoot = drawn++ === 0;
  await draw({
    setup() {
      install?.(getCurrentInstance()!.appContext.app);
      if (isRoot) useGestureKeys();
      return () => h(component, { ...props });
    },
  });
}

export function unmountAll(): void {
  drawn = 0;
  takeAway();
}

/** Presses a key on whatever has the focus, and does what the browser does with it. Answers whether the page took the key */
export const press = async (key: string, modifiers?: Parameters<typeof pressKey>[1]): Promise<boolean> => !(await pressKey(key, modifiers));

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
