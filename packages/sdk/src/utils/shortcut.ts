// Keyboard shortcuts, in the one form they are written in: `cmd+shift+p`. A pack declares one so, a setting holds it so, and
// a key press is compared as one. How it is shown to a person is here too.

/** In the order they are written. `cmd` is the platform's accelerator, ⌘ on a Mac and Ctrl elsewhere; `ctrl` is Control on both */
const MODIFIERS = ['cmd', 'ctrl', 'alt', 'shift'] as const;
type Modifier = (typeof MODIFIERS)[number];
type Held = Readonly<Record<Modifier, boolean>>;

/** The keys written as the character that is on them */
const CHARACTERS = "abcdefghijklmnopqrstuvwxyz0123456789`-=[]\\;',./+";
/** The others: what a key press calls each, and what a Mac's keyboard and any other have on it */
const NAMED = {
  enter: ['Enter', '⏎', 'Enter'],
  escape: ['Escape', 'Esc', 'Esc'],
  tab: ['Tab', '⇥', 'Tab'],
  space: ['Space', 'Space', 'Space'],
  backspace: ['Backspace', '⌫', 'Backspace'],
  delete: ['Delete', '⌦', 'Delete'],
  insert: ['Insert', 'Ins', 'Ins'],
  up: ['ArrowUp', '↑', '↑'],
  down: ['ArrowDown', '↓', '↓'],
  left: ['ArrowLeft', '←', '←'],
  right: ['ArrowRight', '→', '→'],
  home: ['Home', 'Home', 'Home'],
  end: ['End', 'End', 'End'],
  pageup: ['PageUp', 'PgUp', 'PgUp'],
  pagedown: ['PageDown', 'PgDn', 'PgDn'],
} as const;
// prettier-ignore
const FUNCTION_KEYS = [
  'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10', 'f11', 'f12',
  'f13', 'f14', 'f15', 'f16', 'f17', 'f18', 'f19', 'f20', 'f21', 'f22', 'f23', 'f24',
] as const;

/** Hands on what it found so far, so that it takes no depth of the compiler's: a type that names a shortcut may be deep in others */
type CharactersOf<S extends string, Found = never> = S extends `${infer First}${infer Rest}` ? CharactersOf<Rest, Found | First> : Found;
type Key = CharactersOf<typeof CHARACTERS> | keyof typeof NAMED | (typeof FUNCTION_KEYS)[number];

/** Keys pressed together, each by its name, the modifiers first and in this order: `cmd+ctrl+alt+shift+p` */
export type Shortcut = `${'' | 'cmd+'}${'' | 'ctrl+'}${'' | 'alt+'}${'' | 'shift+'}${Key}`;

/** What is read of a key press: a `KeyboardEvent` is one */
export interface KeyPress {
  readonly key: string;
  readonly code: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly isComposing?: boolean;
  getModifierState?(modifier: string): boolean;
}

/** Whether the accelerator is Meta, which it is on a Mac only */
export const primaryModifierIsMeta = (): boolean => /mac/i.test(navigator.platform);

const isKey = (name: string): name is Key =>
  (name.length === 1 && CHARACTERS.includes(name)) || Object.hasOwn(NAMED, name) || (FUNCTION_KEYS as readonly string[]).includes(name);

const write = (held: Held, key: Key): Shortcut =>
  `${MODIFIERS.filter((modifier) => held[modifier])
    .map((modifier) => `${modifier}+`)
    .join('')}${key}` as Shortcut;

/** A shortcut's parts. Its key may be a `+`, so the modifiers are taken off the front one by one */
function read(written: string): { held: Held; key: string } {
  const held = { cmd: false, ctrl: false, alt: false, shift: false };
  let key = written;
  for (;;) {
    const modifier = MODIFIERS.find((name) => key.startsWith(`${name}+`));
    if (!modifier) return { held, key };
    held[modifier] = true;
    key = key.slice(modifier.length + 1);
  }
}

/** The shortcut somebody wrote, whatever the case and the order of its modifiers. Nothing for a text that is none */
export function parseShortcut(written: string): Shortcut | undefined {
  const { held, key } = read(written.trim().toLowerCase());
  return isKey(key) ? write(held, key) : undefined;
}

const PRESSED = new Map(Object.entries(NAMED).map(([name, [pressed]]) => [pressed as string, name as Key]));

/** The characters on the keys that aren't letters or digits, by the key's place on the keyboard (`KeyboardEvent.code`) */
const PLACES: Readonly<Record<string, Key>> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
};

/**
 * The key that was pressed, by what is on it. Shift and Alt change what a key types, `{` for `[` and `π` for `p`, and another
 * alphabet has none of these letters: the key's place on the keyboard says what is on it then.
 */
function keyOf({ key, code, shiftKey, altKey }: KeyPress): Key | undefined {
  if (code === 'Space' || key === ' ') return 'space';
  const typed = PRESSED.get(key) ?? key.toLowerCase();
  if (isKey(typed) && /^[a-z]/.test(typed)) return typed;
  // A French row of digits types others by itself
  const isDigit = code.startsWith('Digit');
  const place = isDigit ? (code.slice(-1) as Key) : PLACES[code];
  if (place && (isDigit || shiftKey || altKey || !isKey(typed))) return place;
  // A sign where a letter is expected is of a keyboard with its letters elsewhere, and which one is there nobody says
  if (code.startsWith('Key') && !/^[!-~]$/.test(typed)) return code.slice(-1).toLowerCase() as Key;
  return isKey(typed) ? typed : undefined;
}

/**
 * The shortcut a key press is. Nothing for a modifier by itself, for a character that AltGr types, while text is being
 * composed, and for a key held with the Windows key, which is the system's.
 */
export function shortcutOf(press: KeyPress, isMac = primaryModifierIsMeta()): Shortcut | undefined {
  if (press.isComposing || press.key === 'Process' || press.getModifierState?.('AltGraph') || (press.metaKey && !isMac)) return undefined;
  const key = keyOf(press);
  const { metaKey, ctrlKey, altKey: alt, shiftKey: shift } = press;
  return key && write(isMac ? { cmd: metaKey, ctrl: ctrlKey, alt, shift } : { cmd: ctrlKey, ctrl: false, alt, shift }, key);
}

/** A shortcut as pressing it here is written (`shortcutOf`): off a Mac, `cmd` and `ctrl` are the same key */
export function asPressed(shortcut: Shortcut, isMac = primaryModifierIsMeta()): Shortcut {
  const { held, key } = read(shortcut);
  return isMac ? shortcut : write({ ...held, cmd: held.cmd || held.ctrl, ctrl: false }, key as Key);
}

/** What the accelerator does in every text field with these: selects, undoes, moves, deletes and runs the clipboard */
const TEXT_ACCELERATORS = new Set(['v', 'z', 'up', 'down', 'left', 'right', 'home', 'end', 'backspace', 'delete']);
const TEXT_ACCELERATORS_ALONE = new Set([...'acxy', 'insert']);
/** Control with these moves and deletes in every text field of a Mac */
const TEXT_CONTROLS = new Set('abdefhknoptvy');

/** Whether a text field that has the focus needs these keys for the text: what types, moves, selects, deletes and undoes */
export function editsText(shortcut: Shortcut, isMac = primaryModifierIsMeta()): boolean {
  const { held, key } = read(asPressed(shortcut, isMac));
  // Alt types a character on a Mac only
  if (!held.cmd && !held.ctrl) return !(FUNCTION_KEYS as readonly string[]).includes(key) && (isMac || !held.alt);
  if (held.alt || (held.cmd && held.ctrl)) return false;
  if (held.ctrl) return TEXT_CONTROLS.has(key);
  return TEXT_ACCELERATORS.has(key) || (!held.shift && TEXT_ACCELERATORS_ALONE.has(key));
}

/** What goes through a list, presses a button, leaves a field and closes a dialog */
const CONTROL_KEYS = new Set(['enter', 'space', 'tab', 'escape', 'up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown']);

/** Whether everything on the screen is worked by these keys, alone or with Shift, so that no command can have them */
export function worksControls(shortcut: Shortcut): boolean {
  const { held, key } = read(shortcut);
  return !held.cmd && !held.ctrl && !held.alt && CONTROL_KEYS.has(key);
}

/** The modifiers in the order the system writes them, each as its keyboard has it */
const ON_MAC = { ctrl: '⌃', alt: '⌥', shift: '⇧', cmd: '⌘' };
const ELSEWHERE = { cmd: 'Ctrl', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' };
/** As `aria-keyshortcuts` names them */
const FOR_READERS = { ctrl: 'Control', alt: 'Alt', shift: 'Shift', cmd: 'Meta' };
const FOR_READERS_ELSEWHERE = { ...FOR_READERS, cmd: 'Control' };

const heldKeys = (held: Held, names: Readonly<Record<string, string>>): string[] =>
  Object.entries(names).flatMap(([modifier, name]) => (held[modifier as Modifier] ? [name] : []));

/** Each key of a shortcut as this machine's keyboard has it: `⇧`, `⌘` and `P` on a Mac, `Ctrl`, `Shift` and `P` elsewhere */
export function shortcutKeys(shortcut: Shortcut, isMac = primaryModifierIsMeta()): string[] {
  const { held, key } = read(asPressed(shortcut, isMac));
  const onKeyboard = Object.hasOwn(NAMED, key) ? NAMED[key as keyof typeof NAMED][isMac ? 1 : 2] : key.toUpperCase();
  return [...heldKeys(held, isMac ? ON_MAC : ELSEWHERE), onKeyboard];
}

/** A shortcut as one text: `⇧⌘P` on a Mac, `Ctrl+Shift+P` elsewhere */
export const formatShortcut = (shortcut: Shortcut, isMac = primaryModifierIsMeta()): string =>
  shortcutKeys(shortcut, isMac).join(isMac ? '' : '+');

/** A shortcut for `aria-keyshortcuts`: `Shift+Meta+P` on a Mac, `Shift+Control+P` elsewhere */
export function ariaShortcut(shortcut: Shortcut, isMac = primaryModifierIsMeta()): string {
  const { held, key } = read(asPressed(shortcut, isMac));
  const name = key === '+' ? 'Plus' : Object.hasOwn(NAMED, key) ? NAMED[key as keyof typeof NAMED][0] : key.toUpperCase();
  return [...heldKeys(held, isMac ? FOR_READERS : FOR_READERS_ELSEWHERE), name].join('+');
}
