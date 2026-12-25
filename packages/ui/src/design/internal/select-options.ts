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

/** An option as the list draws it */
export type ShownOption = Omit<SelectOption<unknown>, 'value'>;

/** A row of the list, known to it by where it stands: a value may be anything, a key has to be a string */
export type SelectRow = { key: string; option: ShownOption } | { key: string; heading: string };

export const rowsOf = (items: SelectItems<unknown>): SelectRow[] =>
  items.map((item, index) => ({ key: String(index), ...('heading' in item ? item : { option: item }) }));

export function optionAt<T>(items: SelectItems<T>, key: string | undefined): SelectOption<T> | undefined {
  const item = key === undefined ? undefined : items[Number(key)];
  return item && !('heading' in item) ? item : undefined;
}

export const LIST =
  'z-popover flex flex-col overflow-hidden rounded-lg border border-line-strong bg-overlay text-fg shadow-popover outline-none';
export const LIST_ROW =
  'flex cursor-default select-none items-center gap-2 rounded px-2 py-1 text-sm outline-none data-[highlighted]:bg-hover data-[disabled]:opacity-50';
