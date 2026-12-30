// The command a model wrote, out of the line that Codex runs it by: a shell that is given it as one word.

/** The shells of a system, where it and what is installed on it have them */
const SHELL = /^(?:\/usr|\/usr\/local|\/opt\/homebrew)?\/bin\/(?:ba|z)?sh$/;

/**
 * The command by itself, where all else in the line is one of these shells told to run it. Any other line is given whole:
 * whoever is asked about it is to see all that it would run
 */
export function commandIn(line: string): string {
  const [shell, option, command, ...more] = wordsOf(line);
  return command !== undefined && more.length === 0 && SHELL.test(shell) && (option === '-lc' || option === '-c') ? command : line;
}

/** A word may be quoted in parts, each in a way of its own */
const WORD = /(?:'[^']*'|"(?:[^"\\]|\\[^])*"|\\[^]|[^\s'"\\])+/g;
const QUOTED = /'([^']*)'|"((?:[^"\\]|\\[^])*)"|\\([^])/g;

/** The words a line was made of, as a shell reads them. None where it is not only words, with a space between each two */
function wordsOf(line: string): string[] {
  const words = line.match(WORD) ?? [];
  if (words.join(' ') !== line) return [];
  return words.map((word) =>
    word.replace(QUOTED, (_, asItIs?: string, quoted?: string, escaped?: string) => {
      return asItIs ?? escaped ?? quoted!.replace(/\\([$`"\\])/g, '$1');
    }),
  );
}
