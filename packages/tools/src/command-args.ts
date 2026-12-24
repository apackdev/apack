/** What a command takes besides `--help` */
export interface CommandArgs {
  /** Options that stand alone */
  flags?: readonly string[];
  /** Options followed by a value, or written `--name=value` */
  values?: readonly string[];
  /** The most arguments that are neither; none when absent */
  words?: number;
}

/**
 * Refuses an argument `command` doesn't declare. One that is ignored reads as one that was obeyed, so a mistyped
 * `--dry-run` would do the real thing.
 */
export function refuseUndeclaredArgs(
  args: readonly string[],
  { flags = [], values = [], words: maxWords = 0 }: CommandArgs,
  command: string,
): void {
  const unknown: string[] = [];
  const words: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const [name, inline] = arg.split(/=(.*)/s, 2) as [string, string | undefined];
    if (!arg.startsWith('-')) words.push(arg);
    else if (flags.includes(name) && inline === undefined) continue;
    else if (!values.includes(name)) unknown.push(arg);
    else if (inline === undefined) {
      const value = args[++i];
      // An option where the value should be means the value was left out
      if (value === undefined || /^--[a-z]/i.test(value)) throw new Error(`${name} needs a value. See ${command} --help.`);
    }
  }
  if (unknown.length > 0) throw new Error(`Unknown option${unknown.length === 1 ? '' : 's'} ${unknown.join(', ')}. See ${command} --help.`);
  const extra = words.slice(maxWords);
  if (extra.length > 0) {
    throw new Error(
      `Unexpected argument${extra.length === 1 ? '' : 's'} ${extra.join(', ')}${maxWords === 0 ? `: ${command} takes options only` : ''}. See ${command} --help.`,
    );
  }
}
