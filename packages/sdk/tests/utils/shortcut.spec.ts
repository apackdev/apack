// A shortcut has one written form, and a key press on any keyboard is compared as one.
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ariaShortcut,
  asPressed,
  editsText,
  formatShortcut,
  parseShortcut,
  shortcutKeys,
  shortcutOf,
  type KeyPress,
  worksControls,
  type Shortcut,
} from '../../src/utils/shortcut.ts';

const MAC = true;
const ELSEWHERE = false;

/** What an American keyboard's keys are called and what Shift makes them type, for each key it has */
const US_KEYS: Record<string, [code: string, shifted: string]> = {
  '`': ['Backquote', '~'],
  '-': ['Minus', '_'],
  '=': ['Equal', '+'],
  '[': ['BracketLeft', '{'],
  ']': ['BracketRight', '}'],
  '\\': ['Backslash', '|'],
  ';': ['Semicolon', ':'],
  "'": ['Quote', '"'],
  ',': ['Comma', '<'],
  '.': ['Period', '>'],
  '/': ['Slash', '?'],
  ...Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map((letter) => [letter, [`Key${letter.toUpperCase()}`, letter.toUpperCase()]])),
  ...Object.fromEntries([...'0123456789'].map((digit) => [digit, [`Digit${digit}`, ')!@#$%^&*('[Number(digit)]!]])),
};
const NAMED: Record<string, string> = {
  enter: 'Enter',
  escape: 'Escape',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  insert: 'Insert',
  ...Object.fromEntries(Array.from({ length: 24 }, (_, index) => [`f${index + 1}`, `F${index + 1}`])),
};

type Held = { cmd?: boolean; ctrl?: boolean; alt?: boolean; shift?: boolean };
const press = (key: string, code: string, held: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...held,
});

/** The press of a written key on an American keyboard, as the window reports it */
function typed(key: string, { cmd = false, ctrl = false, alt = false, shift = false }: Held, isMac: boolean): KeyPress {
  const held = { metaKey: isMac && cmd, ctrlKey: ctrl || (!isMac && cmd), altKey: alt, shiftKey: shift };
  if (key === 'space') return press(alt && isMac ? ' ' : ' ', 'Space', held);
  if (NAMED[key]) return press(NAMED[key], NAMED[key], held);
  const [code, shifted] = US_KEYS[key]!;
  // Option types another character with nearly every key of a Mac, and nothing yet with some
  return press(alt && isMac ? (key === 'e' ? 'Dead' : 'π') : shift ? shifted : key, code, held);
}

const HELD: Held[] = Array.from({ length: 16 }, (_, bits) => ({
  cmd: (bits & 1) > 0,
  ctrl: (bits & 2) > 0,
  alt: (bits & 4) > 0,
  shift: (bits & 8) > 0,
}));
const KEYS = [...Object.keys(US_KEYS), ...Object.keys(NAMED), 'space'];
const every = HELD.flatMap((held) =>
  KEYS.map((key) => ({
    held,
    key,
    written: [...(['cmd', 'ctrl', 'alt', 'shift'] as const).filter((name) => held[name]), key].join('+') as Shortcut,
  })),
);

describe('the written form', () => {
  it('is what a key press is, for every key of a keyboard with everything that can be held with it', () => {
    expect(every.length).toBeGreaterThan(900);
    for (const { held, key, written } of every) {
      expect(shortcutOf(typed(key, held, MAC), MAC), `${written} on a Mac`).toBe(written);
      expect(shortcutOf(typed(key, held, ELSEWHERE), ELSEWHERE), `${written} elsewhere`).toBe(asPressed(written, ELSEWHERE));
    }
  });

  it('is read whatever the case and the order it was written in', () => {
    for (const { written } of every) expect(parseShortcut(written)).toBe(written);
    expect(parseShortcut('Shift+Cmd+P')).toBe('cmd+shift+p');
    expect(parseShortcut(' alt+cmd+Up ')).toBe('cmd+alt+up');
    expect(parseShortcut('cmd++')).toBe('cmd++');
  });

  it('is no text with a key too few, too many or unknown', () => {
    for (const none of ['', 'cmd', 'cmd+', 'cmd+shift', 'p+q', 'cmd+p+q', 'hyper+p', 'cmd+ArrowUp', 'cmd+é', 'f25']) {
      expect(parseShortcut(none), none).toBeUndefined();
    }
  });

  it('is checked where it is typed in', () => {
    expectTypeOf<'cmd+shift+p'>().toExtend<Shortcut>();
    expectTypeOf<'ctrl+`'>().toExtend<Shortcut>();
    expectTypeOf<'shift+cmd+p'>().not.toExtend<Shortcut>();
    expectTypeOf<'cmd+shfit+p'>().not.toExtend<Shortcut>();
    expectTypeOf<string>().not.toExtend<Shortcut>();
  });
});

describe('a key press', () => {
  it('is the letter on the key, wherever the layout has it', () => {
    // A Dvorak keyboard has its L where an American one has P
    expect(shortcutOf(press('l', 'KeyP', { metaKey: true }), MAC)).toBe('cmd+l');
    // and a comma where that has W. What Shift types there is no key by itself, and it is not a W
    expect(shortcutOf(press(',', 'KeyW', { metaKey: true }), MAC)).toBe('cmd+,');
    expect(shortcutOf(press('<', 'KeyW', { metaKey: true, shiftKey: true }), MAC)).toBeUndefined();
  });

  it('is the letter at its place, on a keyboard of another alphabet', () => {
    expect(shortcutOf(press('з', 'KeyP', { metaKey: true }), MAC)).toBe('cmd+p');
    expect(shortcutOf(press('З', 'KeyP', { ctrlKey: true, shiftKey: true }), ELSEWHERE)).toBe('cmd+shift+p');
    expect(shortcutOf(press('ü', 'BracketLeft', { metaKey: true }), MAC)).toBe('cmd+[');
  });

  it('is the digit of its key, on a keyboard that types it with Shift', () => {
    expect(shortcutOf(press('&', 'Digit1', { metaKey: true }), MAC)).toBe('cmd+1');
  });

  it('is the character of a key an American keyboard has no place for', () => {
    expect(shortcutOf(press('+', 'BracketRight', { metaKey: true }), MAC)).toBe('cmd++');
    expect(shortcutOf(press('+', 'NumpadAdd', { metaKey: true }), MAC)).toBe('cmd++');
  });

  it('is Space by its place, whatever that types, and by the space it types where no place is told', () => {
    expect(shortcutOf(press('\u00a0', 'Space', { altKey: true }), MAC)).toBe('alt+space');
    // A program that types for a person may tell what it types alone
    expect(shortcutOf(press(' ', '', { ctrlKey: true }), MAC)).toBe('ctrl+space');
  });

  it('is no shortcut while it is a modifier alone, or text on its way', () => {
    expect(shortcutOf(press('Meta', 'MetaLeft', { metaKey: true }), MAC)).toBeUndefined();
    expect(shortcutOf(press('Shift', 'ShiftLeft', { shiftKey: true }), MAC)).toBeUndefined();
    expect(shortcutOf(press('a', 'KeyA', { isComposing: true }), MAC)).toBeUndefined();
    expect(shortcutOf(press('Process', 'KeyA'), ELSEWHERE)).toBeUndefined();
    // AltGr+Q types an @ on a German keyboard, and is reported as Ctrl and Alt held on Windows
    const altGr = press('@', 'KeyQ', { ctrlKey: true, altKey: true, getModifierState: (name) => name === 'AltGraph' });
    expect(shortcutOf(altGr, ELSEWHERE)).toBeUndefined();
  });

  it("is the system's own with the Windows key", () => {
    expect(shortcutOf(press('l', 'KeyL', { metaKey: true }), ELSEWHERE)).toBeUndefined();
  });
});

describe('Control and the accelerator', () => {
  it('are two keys on a Mac and one elsewhere', () => {
    expect(asPressed('ctrl+`', MAC)).toBe('ctrl+`');
    expect(asPressed('ctrl+`', ELSEWHERE)).toBe('cmd+`');
    expect(asPressed('cmd+ctrl+f', ELSEWHERE)).toBe('cmd+f');
  });
});

it('tells the keys that everything on the screen is worked with from those that a command may have', () => {
  const works = (...shortcuts: Shortcut[]) => shortcuts.filter(worksControls);
  const controls = ['enter', 'space', 'tab', 'shift+tab', 'escape', 'up', 'shift+left', 'home', 'pagedown'] as const;
  expect(works(...controls)).toEqual(controls);
  expect(works('cmd+enter', 'ctrl+space', 'alt+up', 'f5', 'a', 'shift+/')).toEqual([]);
});

describe('what a text field keeps', () => {
  const kept = (isMac: boolean, ...shortcuts: Shortcut[]) => shortcuts.filter((shortcut) => editsText(shortcut, isMac));

  it('is what types, moves, selects, deletes and undoes', () => {
    const everywhere = [
      'a',
      'shift+a',
      'enter',
      'space',
      'up',
      'cmd+a',
      'cmd+c',
      'cmd+v',
      'cmd+shift+v',
      // How a keyboard that has the key copies and pastes too
      'cmd+insert',
      'shift+insert',
      'cmd+z',
      'cmd+shift+left',
    ] as const;
    expect(kept(MAC, ...everywhere)).toEqual(everywhere);
    expect(kept(ELSEWHERE, ...everywhere)).toEqual(everywhere);
  });

  it('is no command that types nothing', () => {
    const commands = ['cmd+k', 'cmd+b', 'cmd+shift+c', 'cmd+alt+up', 'cmd+enter', 'ctrl+space', 'ctrl+`', 'f5', 'f13'] as const;
    expect(kept(MAC, ...commands)).toEqual([]);
    expect(kept(ELSEWHERE, ...commands)).toEqual([]);
  });

  it("is on a Mac what Option types, and Control's own keys for moving", () => {
    expect(kept(MAC, 'alt+p', 'ctrl+e', 'ctrl+k')).toEqual(['alt+p', 'ctrl+e', 'ctrl+k']);
    expect(kept(ELSEWHERE, 'alt+p', 'ctrl+e', 'ctrl+k')).toEqual([]);
  });
});

describe('how one is shown', () => {
  it('is as the keyboard of the machine has it', () => {
    expect([formatShortcut('cmd+shift+p', MAC), formatShortcut('cmd+shift+p', ELSEWHERE)]).toEqual(['⇧⌘P', 'Ctrl+Shift+P']);
    expect([formatShortcut('cmd+enter', MAC), formatShortcut('cmd+enter', ELSEWHERE)]).toEqual(['⌘⏎', 'Ctrl+Enter']);
    expect(shortcutKeys('cmd+ctrl+alt+shift+up', MAC)).toEqual(['⌃', '⌥', '⇧', '⌘', '↑']);
    expect(shortcutKeys('cmd++', MAC)).toEqual(['⌘', '+']);
  });

  it('names Control once where it is the accelerator too', () => {
    expect(shortcutKeys('cmd+ctrl+`', ELSEWHERE)).toEqual(['Ctrl', '`']);
  });

  it('is told to a screen reader by the names it knows', () => {
    expect([ariaShortcut('cmd+shift+p', MAC), ariaShortcut('cmd+shift+p', ELSEWHERE)]).toEqual(['Shift+Meta+P', 'Shift+Control+P']);
    expect(ariaShortcut('cmd+alt+up', ELSEWHERE)).toBe('Alt+Control+ArrowUp');
    expect(ariaShortcut('cmd++', MAC)).toBe('Meta+Plus');
  });
});
