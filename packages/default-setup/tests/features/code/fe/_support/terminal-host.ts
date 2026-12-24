// A terminal as the backend describes it to a window, for a case that draws one
import type { TerminalInfo } from '#features/terminal/be/types.ts';

/** By terminal, the number of the session it runs in: a terminal that is described again has the one it had */
const numbers = new Map<string, number>();
const sessionOf = (id: string): string => {
  if (!numbers.has(id)) numbers.set(id, numbers.size + 1);
  return `${numbers.get(id)}-1700000000000`;
};

/** A terminal, with the fields a host reads */
export const terminalInfo = (id: TerminalInfo['id'], fields: Partial<TerminalInfo> = {}): TerminalInfo => ({
  // The session a window draws it from, which every running terminal has; a case about one that ended passes none
  id,
  session: sessionOf(id),
  title: 'zsh',
  pid: 4242,
  shell: '/bin/zsh',
  cwd: '/tmp',
  active: true,
  submit: '\n',
  ...fields,
});
