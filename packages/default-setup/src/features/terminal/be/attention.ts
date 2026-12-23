// What the terminals' programs want of the person, by what they say they are doing (OSC 7501)
import type { Read } from '@apackdev/state';
import type { AttentionItem } from '@apackdev/sdk/define';
import { terminalNameFor } from '../terminal-name.ts';
import { publishedTerminal, type TerminalRecord } from './sessions.ts';
import type { TerminalStatus } from './types.ts';

/**
 * Everything that is waiting for the person, and what finished or failed without their having looked. Never what a program
 * says in the name of another: a file that is printed to a terminal can say that an agent asks for permission.
 */
export const attentionOf = (terminals: Readonly<Record<string, Read<TerminalRecord>>>): AttentionItem[] =>
  Object.values(terminals).flatMap((terminal) => {
    const { id, customTitle, cwd, title, statuses = [] } = publishedTerminal(terminal);
    const name = customTitle || terminalNameFor(cwd) || title;
    return statuses.flatMap((status): AttentionItem[] => {
      const reason = reasonOf(status);
      if (!reason) return [];
      return [
        {
          // Another one each time it comes to this: what it says of it may change meanwhile, and that is no news
          id: [id, status.id, reason, status.sinceMs].join('/'),
          reason,
          // The terminal first, so that a program can't pass itself off as one that runs somewhere else
          title: status.app ? `${name}, ${status.app}` : name,
          ...detailOf(status),
          since: status.sinceMs,
          surface: 'code',
          open: { type: 'SHOW_TERMINAL', terminalId: id },
        },
      ];
    });
  });

function reasonOf({ state, kind, seen, confirmed }: TerminalStatus): AttentionItem['reason'] | undefined {
  if (confirmed === 'mismatched') return undefined;
  if (state === 'blocked') return kind ?? 'waiting';
  return (state === 'done' || state === 'error') && !seen ? state : undefined;
}

function detailOf({ title, message }: TerminalStatus): { detail?: string } {
  const said = [title, message].filter(Boolean).join(' · ');
  return said ? { detail: said } : {};
}
