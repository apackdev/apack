import type { GitStatusFile } from '@apackdev/git';

/** Whether a path is that of `place`, or of something in the folder `place` is, however deep */
export const isAtOrUnder = (path: string, place: string): boolean =>
  // The top of a disk ends with the sign that parts it from what is in it
  path === place || (path.startsWith(place) && /^[/\\]/.test(path.slice(place.replace(/[/\\]$/, '').length)));

/**
 * The files of a folder as a search's pattern names them from the folder that is searched, what a pattern would read as a
 * sign of its own escaped. Of the searched folder itself it is no pattern: they are all searched
 */
export function patternOf(folder: string, searched: string): string {
  // Windows parts a path with what is a sign in a pattern, and what a name may hold elsewhere
  const path = folder.startsWith('/') ? folder : folder.replaceAll('\\', '/');
  const inside = path.slice(searched.length).replace(/^\//, '');
  return inside && `${inside.replace(/[\\*?[\]{},]|^[!# ]/g, '\\$&')}/**`;
}

/** Where a path is once files and folders have moved: the same place, unless it was one of them or in one */
export function movedPath(path: string, moved: ReadonlyArray<{ readonly from: string; readonly to: string }>): string {
  const move = moved.find(({ from }) => isAtOrUnder(path, from));
  return move ? move.to + path.slice(move.from.length) : path;
}

/** Where a changed file is, and where it was before that where it was renamed */
export const wholeName = ({ path, originalPath }: Pick<GitStatusFile, 'path' | 'originalPath'>): string =>
  originalPath ? `${originalPath} → ${path}` : path;
