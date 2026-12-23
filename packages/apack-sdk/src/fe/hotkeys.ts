import { asPressed, parseShortcut, primaryModifierIsMeta, shortcutOf, type Shortcut } from '../utils/shortcut.ts';

/** What a hotkey setting holds */
export interface KeyboardShortcut {
  key: string;
  modifiers: string[];
  global?: boolean;
}

/** The shortcut a hotkey setting names, in the one form shortcuts are written in. Nothing for a key no keyboard has */
export function shortcutOfHotkey({ modifiers, key }: KeyboardShortcut): Shortcut | undefined {
  const names = [...modifiers, key === ' ' ? 'space' : key.replace(/^arrow/i, '')];
  return parseShortcut(names.map((name) => (name === 'option' ? 'alt' : name)).join('+'));
}

/** What a hotkey setting holds for a shortcut */
export function hotkeyOf(shortcut: Shortcut): KeyboardShortcut {
  const held = /^(?:(?:cmd|ctrl|alt|shift)\+)*/.exec(shortcut)![0];
  const key = shortcut.slice(held.length);
  const named = key.length === 1 ? key : `${key[0].toUpperCase()}${key.slice(1)}`;
  return { modifiers: held.split('+').filter(Boolean), key: ['up', 'down', 'left', 'right'].includes(key) ? `Arrow${named}` : named };
}

export interface HotkeyEvent {
  type: 'HOTKEY_PRESSED';
  key: string;
  /** The key's place on the keyboard (`KeyboardEvent.code`), which says what is on it where Shift changes what it types */
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  allowedActions?: Set<string>;
  preventDefault: () => void;
}

export type HotkeysMap = {
  [action: string]: KeyboardShortcut | null | undefined;
};

export interface SurfaceHotkeyDefinition {
  action: string;
  global?: boolean;
}

/**
 * Whether `event` is the key combination `config` names.
 *
 * `cmd` names the platform's accelerator: Meta on a Mac, and Control everywhere else, where Meta is the Windows or Super
 * key, which nothing sends with a letter. `ctrl` is Control everywhere: `Ctrl+\`` opens a terminal on every platform.
 */
export function matchesHotkey(
  event: Pick<HotkeyEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  config: KeyboardShortcut,
  cmdIsMeta = primaryModifierIsMeta(),
): boolean {
  const shortcut = shortcutOfHotkey(config);
  if (!shortcut) return false;
  const { key, code = '', metaKey, ctrlKey, altKey, shiftKey } = event;
  return shortcutOf({ key, code, metaKey, ctrlKey, altKey, shiftKey }, cmdIsMeta) === asPressed(shortcut, cmdIsMeta);
}

export function processHotkeys<const T extends Record<string, string>, H = unknown>(
  event: HotkeyEvent,
  hotkeys: H | undefined,
  actionMap: T,
  cmdIsMeta = primaryModifierIsMeta(),
): T[keyof T] | undefined {
  if (!hotkeys) return undefined;

  for (const actionName of Object.keys(actionMap) as (keyof T)[]) {
    if (event.allowedActions && !event.allowedActions.has(actionName as string)) continue;
    const hotkeyConfig = (hotkeys as Record<string, unknown>)[actionName as string];
    if (hotkeyConfig && matchesHotkey(event, hotkeyConfig as KeyboardShortcut, cmdIsMeta)) {
      event.preventDefault();
      return actionMap[actionName];
    }
  }

  return undefined;
}

export function createHotkeyProcessor<
  const TMap extends Record<string, string>,
  TContext extends { hotkeys: HotkeysMap } = { hotkeys: HotkeysMap },
  TEvent = HotkeyEvent,
>(actionMap: TMap) {
  return ({ event, context, self }: { event: TEvent; context: TContext; self: { send: (event: { type: TMap[keyof TMap] }) => void } }) => {
    const hotkeyEvent = event as HotkeyEvent;

    const actionType = processHotkeys(hotkeyEvent, context.hotkeys, actionMap);

    if (actionType) {
      self.send({ type: actionType });
    }
  };
}
