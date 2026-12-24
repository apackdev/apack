/**
 * The names the app's classes are written with, as a Tailwind preset: the roles of `tokens.css` as colours, and the
 * sizes, layers and durations beside them. The window and every pack's build take it, so `bg-raised` is one colour
 * everywhere and follows the window's theme.
 */

const color = (token: string): string => `rgb(var(--${token}) / <alpha-value>)`;

const tag = {
  1: color('tag-1'),
  2: color('tag-2'),
  3: color('tag-3'),
  4: color('tag-4'),
  5: color('tag-5'),
  6: color('tag-6'),
  7: color('tag-7'),
  8: color('tag-8'),
  9: color('tag-9'),
};

const colors = {
  transparent: 'transparent',
  current: 'currentColor',
  inherit: 'inherit',
  base: color('base'),
  surface: color('surface'),
  raised: color('raised'),
  overlay: color('overlay'),
  sunken: color('sunken'),
  hover: color('hover'),
  selected: color('selected'),
  line: { DEFAULT: color('line'), strong: color('line-strong') },
  fg: { DEFAULT: color('fg'), muted: color('fg-muted'), subtle: color('fg-subtle'), 'on-accent': color('fg-on-accent') },
  accent: color('accent'),
  success: color('success'),
  warning: color('warning'),
  danger: color('danger'),
  info: color('info'),
  tag,
};

/** A tone written as text takes the shade of it that reads on a panel; every other class takes the tone itself */
const toneText = {
  accent: color('accent-text'),
  success: color('success-text'),
  warning: color('warning-text'),
  danger: color('danger-text'),
  info: color('info-text'),
};

/** What a screen that names Tailwind's own palette asks of it and Tailwind has not: a blue, and two grays between its own */
const palette = {
  primary: { 400: '#4B96F3', 500: '#2D7EE8', 600: '#1E6FD9', 700: '#1A5BB4' },
  neutral: { 750: '#333333', 850: '#1C1C1E' },
};

const names = {
  colors: { ...colors, ...palette },
  fontSize: {
    '2xs': ['10px', '14px'],
    xs: ['11px', '16px'],
    sm: ['12px', '18px'],
    base: ['13px', '20px'],
    lg: ['15px', '22px'],
    xl: ['18px', '26px'],
  } satisfies Record<string, [string, string]>,
  // A menu or a tooltip opened from a dialog is drawn over it
  zIndex: { panel: '10', dialog: '50', popover: '60', toast: '70' },
  transitionDuration: { fast: '100ms', normal: '180ms' },
  // The bar at the top of every pane, which stand beside each other and so are one line
  height: { header: '42px' },
  boxShadow: { popover: '0 1px 2px rgb(var(--shadow) / 0.2), 0 12px 32px -4px rgb(var(--shadow) / 0.35)' },
};

type ThemeColors = { theme: (path: 'colors') => Record<string, string> };

/** From which width of its container on a class applies: `@lg:flex` in a box with `@container` */
const containers = {
  xs: '20rem',
  sm: '24rem',
  md: '28rem',
  lg: '32rem',
  xl: '36rem',
  '2xl': '42rem',
  '3xl': '48rem',
  '4xl': '56rem',
  '5xl': '64rem',
};

/** What Tailwind gives a plugin, as far as this one uses it */
interface PluginTools {
  addUtilities(utilities: Record<string, Record<string, string>>): void;
  matchVariant(
    name: string,
    rule: (width: string) => string,
    options: { values: Record<string, string>; sort: (a: { value: string }, b: { value: string }) => number },
  ): void;
}

const widths = Object.values(containers);

/**
 * What makes a class that holds from a width on win over one that always holds, and a wider one over a narrower. The window
 * has a stylesheet and each pack one of its own, with the classes that it uses, so of two that are as strong the one loaded
 * last would win: a pack that writes `flex-col` would undo the window's `@lg:flex-row`. It holds for whatever has a class,
 * and adds less than a state does, so `hover:` wins over them all.
 */
const strengthOf = (width: string): string => ':not(html)'.repeat(Math.max(widths.indexOf(width), 0) + 1);

/** A pane is as wide as the person made it, whatever the window is, so what it holds is laid out by its own width */
function containerQueries({ addUtilities, matchVariant }: PluginTools): void {
  addUtilities({ '.\\@container': { 'container-type': 'inline-size' } });
  matchVariant('@', (width) => `@container (min-width: ${width}) { &${strengthOf(width)} }`, {
    values: containers,
    sort: (a, b) => parseFloat(a.value) - parseFloat(b.value),
  });
}

export const uiTailwindPreset = {
  // For the screens that still write `dark:`, which is then the window's theme and not the machine's
  darkMode: ['selector', '[data-theme="dark"]'] as ['selector', string],
  theme: {
    // Added to Tailwind's own theme while screens still name its palette. Once none does, `...names` in its place makes a
    // class outside these names produce no CSS, and `palette` goes.
    extend: names,
    // `text-base` is the size: the ground of the same name is no colour of text
    textColor: ({ theme }: ThemeColors) => {
      const { base: _ground, ...rest } = theme('colors');
      return { ...rest, ...toneText };
    },
    borderColor: ({ theme }: ThemeColors) => ({ ...theme('colors'), DEFAULT: color('line') }),
  },
  plugins: [containerQueries],
};

export default uiTailwindPreset;
