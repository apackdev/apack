import type { GitStatusFile } from '@apackdev/git';

/** Whether a path is that of `place`, or of something in the folder `place` is, however deep */
export const isAtOrUnder = (path: string, place: string): boolean =>
  // The top of a disk ends with the sign that parts it from what is in it
  path === place || (path.startsWith(place) && /^[/\\]/.test(path.slice(place.replace(/[/\\]$/, '').length)));

/** The sign that parts the names of a path. One on Windows begins with the letter of a disk, or with two of these */
const signIn = (path: string): string => (path.startsWith('/') ? '/' : '\\');

/** The folder that a file or a folder is in. The top of a disk, which nothing is over, is in itself */
export function parentOf(path: string): string {
  const parent = path.slice(0, path.lastIndexOf(signIn(path)));
  return parent === '' || /^[a-z]:$/i.test(parent) ? parent + signIn(path) : parent;
}

/** What a file or a folder is called: the last name in its path, and of the top of a disk what there is */
export const lastNameOf = (path: string): string => path.split(signIn(path)).findLast(Boolean) ?? path;

/** Where something is that has this name in a folder */
export const pathIn = (folder: string, name: string): string => folder + (folder.endsWith(signIn(folder)) ? '' : signIn(folder)) + name;

/** A path as it is written from a folder that it is in */
export const pathFrom = (folder: string, path: string): string => path.slice(folder.length).replace(/^[/\\]/, '');

/** The folders something is in, the nearest first, up to `top`, which is left out */
export function foldersAbove(path: string, top: string): string[] {
  const folder = parentOf(path);
  return folder === path || folder === top || !isAtOrUnder(folder, top) ? [] : [folder, ...foldersAbove(folder, top)];
}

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
