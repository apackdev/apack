import type { Component } from 'vue';

export interface SelectOption<T> {
  value: T;
  label: string;
  icon?: Component;
  /** A second line, for a choice its name alone doesn't explain */
  description?: string;
  disabled?: boolean;
}

export type SelectItems<T> = readonly (SelectOption<T> | { heading: string })[];

/** An option as the list draws it, known to it by where it stands: a value may be anything, a key has to be a string */
export type SelectRow = { key: string; option: Omit<SelectOption<unknown>, 'value'> } | { key: string; heading: string };

export const LIST =
  'z-popover flex flex-col overflow-hidden rounded-lg border border-line-strong bg-overlay text-fg shadow-popover outline-none';
export const LIST_ROW =
  'flex cursor-default select-none items-center gap-2 rounded px-2 py-1 text-sm outline-none data-[highlighted]:bg-hover data-[disabled]:opacity-50';
