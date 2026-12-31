import type { Component } from 'vue';
import type { Shortcut } from '@apackdev/sdk/utils/pure';

/** Something a menu does, or with `items` a menu of its own */
export interface MenuAction {
  label: string;
  /** What stands below that, for one its name alone doesn't explain */
  description?: string;
  icon?: Component;
  /** The keys that do the same, which it shows and doesn't listen for */
  shortcut?: Shortcut;
  /** It takes something away */
  danger?: boolean;
  /** For what is on or off: whether it is on. Left out, there is nothing to be on */
  checked?: boolean;
  disabled?: boolean;
  /** The menu stays open, for one of several that are turned on and off one after another. `run` is called at once */
  staysOpen?: boolean;
  items?: readonly MenuItem[];
  /** Called once the menu has closed and given the focus back, so what it opens or edits can take it */
  run?(): void;
}

export type MenuItem =
  | MenuAction
  | { separator: true }
  | { heading: string }
  /** A row drawn by the slot of this name, for one that holds a field */
  | { slot: string };

export const MENU =
  'z-popover max-h-[var(--reka-dropdown-menu-content-available-height)] min-w-44 max-w-80 overflow-y-auto rounded-lg border border-line-strong bg-overlay p-1 text-fg shadow-popover outline-none';
