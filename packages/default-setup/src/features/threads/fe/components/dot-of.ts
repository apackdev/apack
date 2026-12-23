import { h, type Component } from 'vue';

const dots = new Map<string | undefined, Component>();

/** A dot of a colour, where an icon stands: the same component each time, so that what is drawn with it isn't drawn anew */
export function dotOf(color: string | undefined): Component {
  const known = dots.get(color);
  if (known) return known;
  const dot = () =>
    h('span', {
      'class': ['h-2 w-2 shrink-0 rounded-full', !color && 'bg-fg-subtle'],
      'style': color && { backgroundColor: color },
      'aria-hidden': true,
    });
  dots.set(color, dot);
  return dot;
}
