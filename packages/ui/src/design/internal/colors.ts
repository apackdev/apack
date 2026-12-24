/** The colours there are to pick from, each with what a screen reader calls it */
export const COLOR_NAMES: Readonly<Record<string, string>> = {
  '#6B7280': 'Gray',
  '#EF4444': 'Red',
  '#F59E0B': 'Amber',
  '#10B981': 'Emerald',
  '#3B82F6': 'Blue',
  '#6366F1': 'Indigo',
  '#8B5CF6': 'Violet',
  '#A855F7': 'Purple',
  '#EC4899': 'Pink',
  '#14B8A6': 'Teal',
  '#84CC16': 'Lime',
  '#F97316': 'Orange',
  '#06B6D4': 'Cyan',
  '#0EA5E9': 'Sky',
  '#78716C': 'Stone',
};

export const DEFAULT_COLORS: readonly string[] = Object.keys(COLOR_NAMES);
