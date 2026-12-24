import type { MenuItem } from '@apackdev/ui/design/Menu';

/** The items of a menu by what belongs together, with a line between one group and the next. A group that holds nothing has none */
export const inGroups = (...groups: MenuItem[][]): MenuItem[] =>
  groups.filter(({ length }) => length > 0).flatMap((items, index) => (index === 0 ? items : [{ separator: true } as const, ...items]));
