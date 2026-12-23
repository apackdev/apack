/**
 * The window's colours as plain values, for what draws without CSS: Monaco, a terminal's canvas. Everything else names a
 * class or a variable of `tokens.css` and follows the theme by itself.
 */

/** The variables of `tokens.css` */
export type TokenName =
  | 'base'
  | 'surface'
  | 'raised'
  | 'overlay'
  | 'sunken'
  | 'hover'
  | 'selected'
  | 'line'
  | 'line-strong'
  | 'fg'
  | 'fg-muted'
  | 'fg-subtle'
  | 'fg-on-accent'
  | `${'accent' | 'success' | 'warning' | 'danger' | 'info'}${'' | '-text'}`
  | `tag-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`
  | `syntax-${'comment' | 'keyword' | 'string' | 'number' | 'type' | 'function' | 'variable' | 'meta'}`;

export type ThemeName = 'dark' | 'light';

/** The theme the window is drawn in */
export function currentTheme(): ThemeName {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

/** A token's colour in the current theme, as `#rrggbb`; with an opacity between 0 and 1, as `#rrggbbaa` */
export function tokenColor(name: TokenName, opacity?: number): string {
  const channels = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim().split(/\s+/).map(Number);
  if (channels.length !== 3 || channels.some(Number.isNaN)) throw new Error(`This window defines no colour --${name}`);
  const parts = opacity === undefined ? channels : [...channels, Math.round(opacity * 255)];
  return `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

/** Calls `listener` each time the window changes theme, until the function it returns is called */
export function onThemeChange(listener: (theme: ThemeName) => void): () => void {
  let theme = currentTheme();
  const observer = new MutationObserver(() => {
    if (currentTheme() === theme) return;
    theme = currentTheme();
    listener(theme);
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
