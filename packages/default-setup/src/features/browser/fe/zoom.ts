// How large a page is drawn, 1 being its own size.

/** The sizes it is stepped through */
const SIZES = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

/** The next size up or down. Sizes a hair apart are one, since a page answers with one it has rounded. */
export function zoomBeside(zoom: number, step: 'in' | 'out'): number {
  const next = step === 'in' ? SIZES.find((size) => size > zoom + 0.01) : SIZES.findLast((size) => size < zoom - 0.01);
  return next ?? zoom;
}
