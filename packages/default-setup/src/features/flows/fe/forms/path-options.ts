import type { SelectItems } from '@apackdev/ui/design/Select';
import { parsePath } from '../../model/paths.ts';
import type { PathOption } from '../../model/shapes.ts';

/** What is said of a path beside its name */
export const aboutPath = ({ path, description, isUnsure }: PathOption): string =>
  [path, description, isUnsure && 'may not have run'].filter(Boolean).join(' · ');

/** What a step could read, to pick from: under what happened, and under each step before it */
export function pathOptions(paths: readonly PathOption[]): SelectItems<string> {
  const sourceOf = (path: string) => JSON.stringify(parsePath(path)!.slice(0, path.startsWith('$.steps.') ? 2 : 1));
  return paths.flatMap((option, index) => {
    const row = { value: option.path, label: option.label, description: aboutPath(option) };
    const isFirst = index === 0 || sourceOf(paths[index - 1]!.path) !== sourceOf(option.path);
    return isFirst ? [{ heading: option.from }, row] : [row];
  });
}
