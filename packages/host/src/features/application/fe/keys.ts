/// <reference lib="dom" />
// The window's one key handler: which command the keys pressed run. What has the focus hears them first, so a list, an
// editor or a terminal keeps those it takes, and a text those it is written with. What is left is a command's or nobody's.
import type { Read } from '@apackdev/state';
import { asPressed, editsText, shortcutOf, type Shortcut } from '@apackdev/sdk/utils/pure';
import { applying, commandPressed, type SurfaceData } from './palette/commands.ts';
import type { ShellContext, ShellEvent, ShellOptions } from './types.ts';

interface KeyScope {
  /** What the shell holds; nothing once it is stopped */
  data(): Read<ShellContext> | undefined;
  surfaceData: SurfaceData;
  send(event: ShellEvent): void;
}

/** What surfaces draw in the window, each part with the surface it is of (`data-contribution-owner`) */
const SURFACE_PARTS = ['canvas', 'panel', 'chat'].map((area) => `[data-contribution-area="${area}"]`).join();
/** Where text is written, which it isn't in what is ticked, picked or slid */
const TEXT =
  'input:not([type="checkbox"], [type="radio"], [type="range"]), textarea, select, [contenteditable]:not([contenteditable="false"]), .monaco-editor';
/** The kit's `Dialog` */
const DIALOG = '[data-dialog]';

const MODIFIERS = ['metaKey', 'ctrlKey', 'altKey', 'shiftKey'] as const;

/**
 * A press a command took is marked as used while it is handled (`preventDefault`), and every other goes on: what listens
 * after this may still have a use for it, as a popout has for the key that closes one (`closeOnItsKey`, the renderer's).
 */
export function listenKeys(target: EventTarget | undefined, { data, surfaceData, send }: KeyScope): () => void {
  if (!target) return () => {};
  /** The command that goes on for as long as its keys are held, and which those are */
  let held: { command: string; code: string; modifiers: readonly (typeof MODIFIERS)[number][] } | undefined;

  const letGo = () => {
    if (!held) return;
    const { command } = held;
    held = undefined;
    send({ type: 'RELEASE_COMMAND', command });
  };

  const onKeyDown = (event: Event) => {
    const press = event as KeyboardEvent;
    const now = data();
    if (!now || now.shortcutsPaused || press.defaultPrevented) return;
    const shortcut = shortcutOf(press);
    const on = press.target as Partial<HTMLElement> | null;
    if (!shortcut || (on?.closest?.(TEXT) && editsText(shortcut))) return;

    // What is under a dialog waits until that is answered. The palette is one too, and lists all of it
    const isWaiting = !now.palette.isOpen && Boolean(on?.ownerDocument?.querySelector(DIALOG));
    const commands = applying(now.windowCommands, surfaceData).filter(({ everywhere }) => everywhere || !isWaiting);
    const command = commandPressed(commands, shortcut, {
      focused: on?.closest?.<HTMLElement>(SURFACE_PARTS)?.dataset.contributionOwner,
      open: now.activeSurfaceId,
    });
    if (!command) return;
    press.preventDefault();
    if (press.repeat && !command.repeats) return;
    if (command.released) {
      // The palette doesn't list it: it is nothing to choose
      if (now.palette.isOpen) return;
      letGo();
      held = { command: command.key, code: press.code, modifiers: MODIFIERS.filter((modifier) => press[modifier]) };
    }
    send({ type: 'RUN_COMMAND', command: command.key });
  };

  const onKeyUp = (event: Event) => {
    const up = event as KeyboardEvent;
    // While ⌘ is held a Mac says of no other key that it was let go of, and then only of ⌘
    if (held && (up.code === held.code || held.modifiers.some((modifier) => !up[modifier]))) letGo();
  };

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('blur', letGo);
  return () => {
    target.removeEventListener('keydown', onKeyDown);
    target.removeEventListener('keyup', onKeyUp);
    target.removeEventListener('blur', letGo);
  };
}

/** Runs the commands whose keys are pressed over a page of the in-app browser */
export function listenPageKeys(pageKeys: ShellOptions['pageKeys'], { data, surfaceData, send }: KeyScope): () => void {
  if (!pageKeys) return () => {};
  return pageKeys.onPressed((shortcut, isRepeat) => {
    const now = data();
    const command = now && commandPressed(applying(now.windowCommands, surfaceData), shortcut, { open: now.activeSurfaceId });
    if (command && (!isRepeat || command.repeats)) send({ type: 'RUN_COMMAND', command: command.key, inPage: true });
  });
}

/** What a page that has an editor does by these: it makes a text bold, italic, underlined and code, and completes a word */
const OF_EDITORS: readonly Shortcut[] = ['cmd+b', 'cmd+i', 'cmd+u', 'cmd+e', 'ctrl+space'];

/**
 * What a page of the in-app browser leaves to the window: the shortcuts that work now in the surface that is open. It keeps
 * those a text is written with, since nobody knows whether one has the focus in it, and one that goes on for as long as its
 * keys are held can't be pressed over it, as nothing says when they are let go of.
 */
export const pageShortcuts = (
  { windowCommands, activeSurfaceId }: Pick<Read<ShellContext>, 'windowCommands' | 'activeSurfaceId'>,
  surfaceData: SurfaceData,
) =>
  applying(windowCommands, surfaceData).flatMap(({ shortcut, surface, everywhere, released }): Shortcut[] => {
    if (!shortcut || released || !(everywhere || surface === activeSurfaceId)) return [];
    const pressed = asPressed(shortcut);
    return editsText(pressed) || OF_EDITORS.some((kept) => asPressed(kept) === pressed) ? [] : [pressed];
  });
