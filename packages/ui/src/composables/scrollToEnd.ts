/**
 * Leads to the end of what `box` holds, moving there, for whoever pressed to get there. Who asked for less motion is taken
 * there at once: the stylesheet answers them everywhere else, but not for a scroll that a script asks to be smooth.
 */
export function scrollToEnd(box: Element): void {
  const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  box.scrollTo({ top: box.scrollHeight, behavior: isStill ? 'instant' : 'smooth' });
}
