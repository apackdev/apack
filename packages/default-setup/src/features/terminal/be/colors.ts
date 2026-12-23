import type { TerminalColors } from '@apackdev/sdk/services';

/** The sixteen colours a program names by number, in palette order */
const ANSI = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const;

type TerminalPalette = Record<(typeof ANSI)[number] | 'background' | 'foreground' | 'cursor' | 'cursorText' | 'selection', `#${string}`>;

/**
 * The colours a terminal is drawn in, in each of the app's themes. The ground is the app's `--surface`
 * (`@apackdev/ui/tokens.css`), so a terminal is one with the canvas around it.
 *
 * **One declaration, read by both halves.** The window draws with it and the backend hands it to the host
 * when a session starts, because the host is what answers a program that asks the terminal for its colours
 * — which is how a program picks a light or a dark theme. Two copies would be a window drawn in one palette
 * and a program told about another.
 */
export const TERMINAL_PALETTES: Record<'dark' | 'light', TerminalPalette> = {
  dark: {
    background: '#1b1b1b',
    foreground: '#d4d4d4',
    cursor: '#d4d4d4',
    cursorText: '#1b1b1b',
    selection: '#264f78',
    black: '#000000',
    red: '#cd3131',
    green: '#0dbc79',
    yellow: '#e5e510',
    blue: '#2472c8',
    magenta: '#bc3fbc',
    cyan: '#11a8cd',
    white: '#e5e5e5',
    brightBlack: '#666666',
    brightRed: '#f14c4c',
    brightGreen: '#23d18b',
    brightYellow: '#f5f543',
    brightBlue: '#3b8eea',
    brightMagenta: '#d670d6',
    brightCyan: '#29b8db',
    brightWhite: '#e5e5e5',
  },
  light: {
    background: '#ffffff',
    foreground: '#1d1d21',
    cursor: '#1d1d21',
    cursorText: '#ffffff',
    selection: '#b9d5f7',
    black: '#000000',
    red: '#b91c1c',
    green: '#107c10',
    yellow: '#7a5c00',
    blue: '#0451a5',
    magenta: '#a21caf',
    cyan: '#0b6e84',
    white: '#52525b',
    brightBlack: '#62626c',
    brightRed: '#cd3131',
    brightGreen: '#15803d',
    brightYellow: '#92620a',
    brightBlue: '#1a5bb4',
    brightMagenta: '#bc05bc',
    brightCyan: '#0e7490',
    brightWhite: '#3f3f46',
  },
};

/** A palette as a session is told it */
export function terminalColors(palette: TerminalPalette): TerminalColors {
  const { foreground, background, cursor } = palette;
  return { foreground, background, cursor, ansi: ANSI.map((name) => palette[name]) };
}
