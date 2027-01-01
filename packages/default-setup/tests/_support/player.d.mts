/** What an agent said, as `played.json` beside the program has it */
export interface Played {
  /** Each line, `after` the key of the last that it was told before that */
  lines: Array<{ after?: string; line: object }>;
  /** What it answers where it is asked, by the method or the `subtype`, or by the method and the thread it is asked of */
  answers: Record<string, unknown>;
  /** What the agent called a line that it was told by the name for it. The app names its own otherwise, and hears of that one */
  named?: string;
  /** What it ends with, and whether it does that once it has said all, or where it is told that nothing more comes */
  end: { code: number; byItself: boolean };
}

export function keyOf(line: Record<string, unknown>): string;
