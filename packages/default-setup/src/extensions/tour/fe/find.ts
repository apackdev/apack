// Finds what is on the screen by what a person knows it by, and waits for what is on its way.

/** Looks for something each time anew, since what is there may be drawn again */
export interface Find {
  (): HTMLElement | undefined;
  /** What it looks for, for whoever reads that it never came */
  readonly what: string;
}
type Name = string | RegExp;

/** What cannot come would be waited for without end, and nothing says that it can't, but that the page stays as it is */
const GIVE_UP_MS = 20_000;

const inSight = (selector: string, what: Name, isIt: (one: HTMLElement) => boolean): Find =>
  Object.assign(() => Array.from(document.querySelectorAll<HTMLElement>(selector)).find((one) => one.checkVisibility() && isIt(one)), {
    what: `${selector} ${what}`.trim(),
  });

/** What a control is called: by its label where it has one, or else by the words on it */
const nameOf = (one: HTMLElement): string => (one.getAttribute('aria-label') ?? one.textContent!).replace(/\s+/g, ' ').trim();

export const part = (selector: string): Find => inSight(selector, '', () => true);
export const holding = (selector: string, words: string): Find =>
  inSight(selector, `with ${words}`, (one) => one.textContent!.includes(words));
export const named = (selector: string, name: Name): Find =>
  inSight(selector, name, (one) => (typeof name === 'string' ? nameOf(one) === name : name.test(nameOf(one))));
export const button = (name: Name): Find => named('button, [role="radio"]', name);
export const row = (name: Name): Find => named('[role="treeitem"], [role="option"]', name);

/** Settles with what is looked for as soon as it is there */
export function appears(find: Find, over: AbortSignal): Promise<HTMLElement> {
  const { promise, resolve, reject } = Promise.withResolvers<HTMLElement>();
  const giveUp = () => reject(over.aborted ? over.reason : new Error(`There is no ${find.what}`));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    const found = find();
    if (found) resolve(found);
    clearTimeout(timer);
    timer = setTimeout(giveUp, GIVE_UP_MS);
  };
  const changes = new MutationObserver(look);
  changes.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  over.addEventListener('abort', giveUp);
  if (over.aborted) giveUp();
  look();
  return promise.finally(() => {
    changes.disconnect();
    clearTimeout(timer);
    over.removeEventListener('abort', giveUp);
  });
}
