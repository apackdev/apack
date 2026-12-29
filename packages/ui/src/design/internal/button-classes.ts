export type ButtonVariant = 'solid' | 'soft' | 'ghost' | 'outline' | 'link';
/** `on-accent` is for a button that stands on the accent's own color */
export type ButtonTone = 'neutral' | 'accent' | 'on-accent' | 'danger' | 'success' | 'warning';
export type ButtonSize = 'sm' | 'md';

// Each class is written whole, which is how Tailwind finds it. A tone's text reads on up to 15% of the tone itself
const LOOKS: Record<ButtonVariant, Record<ButtonTone, string>> = {
  solid: {
    neutral: 'bg-line-strong text-fg enabled:hover:brightness-110',
    accent: 'bg-accent text-fg-on-accent enabled:hover:brightness-90',
    'on-accent': 'bg-fg-on-accent [color:rgb(var(--accent))] enabled:hover:brightness-90',
    danger: 'bg-danger text-fg-on-accent enabled:hover:brightness-90',
    success: 'bg-success text-fg-on-accent enabled:hover:brightness-90',
    warning: 'bg-warning text-fg-on-accent enabled:hover:brightness-90',
  },
  soft: {
    neutral: 'bg-raised text-fg enabled:hover:bg-hover',
    accent: 'bg-accent/10 text-accent enabled:hover:bg-accent/15',
    'on-accent': 'bg-[rgb(var(--shadow)/0.2)] text-fg-on-accent enabled:hover:bg-[rgb(var(--shadow)/0.3)]',
    danger: 'bg-danger/10 text-danger enabled:hover:bg-danger/15',
    success: 'bg-success/10 text-success enabled:hover:bg-success/15',
    warning: 'bg-warning/10 text-warning enabled:hover:bg-warning/15',
  },
  ghost: {
    neutral: 'text-fg-muted enabled:hover:bg-hover enabled:hover:text-fg aria-expanded:bg-hover aria-expanded:text-fg',
    accent: 'text-accent enabled:hover:bg-accent/10',
    'on-accent': 'text-fg-on-accent enabled:hover:bg-[rgb(var(--shadow)/0.2)]',
    danger: 'text-danger enabled:hover:bg-danger/10',
    success: 'text-success enabled:hover:bg-success/10',
    warning: 'text-warning enabled:hover:bg-warning/10',
  },
  outline: {
    neutral: 'border border-line-strong text-fg enabled:hover:bg-hover',
    accent: 'border border-accent/50 text-accent enabled:hover:bg-accent/10',
    'on-accent': 'border border-fg-on-accent/50 text-fg-on-accent enabled:hover:bg-[rgb(var(--shadow)/0.2)]',
    danger: 'border border-danger/50 text-danger enabled:hover:bg-danger/10',
    success: 'border border-success/50 text-success enabled:hover:bg-success/10',
    warning: 'border border-warning/50 text-warning enabled:hover:bg-warning/10',
  },
  link: {
    neutral: 'enabled:hover:text-fg',
    accent: 'text-accent',
    'on-accent': 'text-fg-on-accent',
    danger: 'text-danger',
    success: 'text-success',
    warning: 'text-warning',
  },
};

const BOX = 'inline-flex shrink-0 select-none items-center justify-center rounded-md';
/** Words among others: as large as they are, and cut short where they don't fit */
const WORDS = 'inline-block max-w-full truncate rounded text-left align-bottom enabled:hover:underline';

/** What every button has in common, and how this one looks */
export const buttonClasses = (variant: ButtonVariant, tone: ButtonTone): string[] => [
  variant === 'link' ? WORDS : BOX,
  'transition-colors duration-fast disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-default',
  LOOKS[variant][tone],
];

/** Keeps a press of a button that is still at work from being heard, without taking the focus away as `disabled` would */
export function swallowPress(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}
