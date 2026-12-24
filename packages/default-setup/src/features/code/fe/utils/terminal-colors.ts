/**
 * The colors a terminal is drawn in, in each of the app's themes. The background is the app's `--surface`
 * (`@apackdev/ui/tokens.css`), so a terminal is one with the canvas around it.
 *
 * `ansi` is the sixteen a program names by number: black, red, green, yellow, blue, magenta, cyan and white, and each of
 * them bright.
 */
export const TERMINAL_COLORS = {
  dark: {
    background: 0x1b1b1b,
    foreground: 0xd4d4d4,
    cursor: 0xd4d4d4,
    cursorText: 0x1b1b1b,
    selectionBackground: 0x264f78,
    selectionForeground: null,
    ansi: [
      0x000000, 0xcd3131, 0x0dbc79, 0xe5e510, 0x2472c8, 0xbc3fbc, 0x11a8cd, 0xe5e5e5, 0x666666, 0xf14c4c, 0x23d18b, 0xf5f543, 0x3b8eea,
      0xd670d6, 0x29b8db, 0xe5e5e5,
    ],
  },
  light: {
    background: 0xffffff,
    foreground: 0x1d1d21,
    cursor: 0x1d1d21,
    cursorText: 0xffffff,
    selectionBackground: 0xb9d5f7,
    selectionForeground: null,
    ansi: [
      0x000000, 0xb91c1c, 0x107c10, 0x7a5c00, 0x0451a5, 0xa21caf, 0x0b6e84, 0x52525b, 0x62626c, 0xcd3131, 0x15803d, 0x92620a, 0x1a5bb4,
      0xbc05bc, 0x0e7490, 0x3f3f46,
    ],
    // Most programs choose their colors for a dark background, so on a light one text is darkened until it reads
    minimumContrast: 4.5,
    matchBackground: 0xf6dfa4,
    currentMatchBackground: 0xf2b84b,
  },
};
