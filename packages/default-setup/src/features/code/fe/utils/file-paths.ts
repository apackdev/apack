/** Whether a path is that of `place`, or of something in the folder `place` is, however deep */
export const isAtOrUnder = (path: string, place: string): boolean =>
  path === place || (path.startsWith(place) && /^[/\\]/.test(path.slice(place.length)));

/** Where a path is once files and folders have moved: the same place, unless it was one of them or in one */
export function movedPath(path: string, moved: ReadonlyArray<{ readonly from: string; readonly to: string }>): string {
  const move = moved.find(({ from }) => isAtOrUnder(path, from));
  return move ? move.to + path.slice(move.from.length) : path;
}
