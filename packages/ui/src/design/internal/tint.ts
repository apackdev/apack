/**
 * How something looks in a colour a person made up: a faint ground of it, and words in it mixed with the theme's own
 * text, so that they read on that ground in both themes whatever the colour is.
 */
export const tint = (color: string): { background: string; color: string } => ({
  background: `color-mix(in srgb, ${color} 15%, transparent)`,
  color: `color-mix(in srgb, ${color} 45%, rgb(var(--fg)))`,
});
