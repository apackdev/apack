export type Side = 'top' | 'bottom' | 'left' | 'right';

interface Box {
  width: number;
  height: number;
}

const ACROSS: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
/** Between the two boxes, and between the placed one and the window's edge */
const GAP = 6;
const MARGIN = 4;

/**
 * Where a box goes beside an element, centred on it or beginning where it does: on the side asked for, or across from it
 * when only there is room, and never past the window's edge.
 */
export function placeBeside(
  anchor: DOMRectReadOnly,
  box: Box,
  side: Side,
  view: Box,
  align: 'center' | 'start' = 'center',
): { left: number; top: number } {
  const room: Record<Side, number> = {
    top: anchor.top,
    bottom: view.height - anchor.bottom,
    left: anchor.left,
    right: view.width - anchor.right,
  };
  const isVertical = side === 'top' || side === 'bottom';
  const needed = (isVertical ? box.height : box.width) + GAP + MARGIN;
  const at = room[side] < needed && room[ACROSS[side]] >= needed ? ACROSS[side] : side;

  const within = (start: number, length: number, end: number) => Math.max(MARGIN, Math.min(start, end - length - MARGIN));
  const along = (start: number, length: number, own: number) => (align === 'start' ? start : start + (length - own) / 2);
  const left =
    at === 'left' ? anchor.left - GAP - box.width : at === 'right' ? anchor.right + GAP : along(anchor.left, anchor.width, box.width);
  const top =
    at === 'top' ? anchor.top - GAP - box.height : at === 'bottom' ? anchor.bottom + GAP : along(anchor.top, anchor.height, box.height);
  return { left: within(left, box.width, view.width), top: within(top, box.height, view.height) };
}
