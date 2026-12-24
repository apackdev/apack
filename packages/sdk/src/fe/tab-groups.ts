/**
 * The colours a tab group may take, and the type of one.
 *
 * The list is the declaration and the union is derived from it. Written side by side they drifted into different
 * orders, and nothing would have caught a colour in the union that the list left out: what iterates this is the
 * picker and the rotation below, so such a colour would simply never be offered.
 */
export const ALL_COLORS = ['blue', 'orange', 'purple', 'green', 'red', 'teal', 'yellow', 'pink', 'gray'] as const;

export type TabGroupColor = (typeof ALL_COLORS)[number];

/** The colour of a new group, which is not that of the last one in its row */
export function getNextAvailableColor(tabGroups: readonly { color: TabGroupColor; isPinned?: boolean }[], isPinned = false): TabGroupColor {
  const sameRowGroups = tabGroups.filter((g) => (g.isPinned || false) === isPinned);
  const lastColor = sameRowGroups[sameRowGroups.length - 1]?.color;
  const nextIndex = tabGroups.length % ALL_COLORS.length;
  return ALL_COLORS[nextIndex] === lastColor ? ALL_COLORS[(nextIndex + 1) % ALL_COLORS.length] : ALL_COLORS[nextIndex];
}
