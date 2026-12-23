// A summary, which takes the place of what it sums up: of an agent's whole session, which the agent shortens to it, or
// of what was said from a message on, of which the agents then know no more than it says.
import { transact } from '#generated/ears.ts';
import { chatCommands } from '#features/threads/be/repository/index.ts';
import { chatService as chat } from '#features/threads/be/services/chat.ts';
import { cutThread, dropTurns } from './cut.ts';
import type { Reply } from './reply.ts';
import { changeTurn } from './repository.ts';
import type { Turn } from '../entities.ts';

/** What an agent is told that is to sum up what was said from one of the user's messages on */
export function summaryPrompt(message: string): string {
  return [
    'The user wants this conversation summed up from one of their messages on. That message is:',
    `<message>\n${message}\n</message>`,
    'What you write takes the place of that message and of all that came after it: you will remember what was said before it, '
      + 'and of the rest only your summary. So put in what is needed to go on: what the user asked for, what was decided and '
      + 'why, which files were changed and how, what was found out, what did not work and what is left to do. Leave out what '
      + 'was said before that message.',
    'Use no tools and change nothing. Answer with the summary and nothing else.',
  ].join('\n\n');
}

/** A summary as it is written, which is put in its place once it is whole */
export function createSummary(turn: Turn, agent: string): Reply {
  /** Each a paragraph of its own */
  const parts = new Map<string, string>();
  const nothing = () => {};
  return {
    say: (delta, part) => void parts.set(part, (parts.get(part) ?? '') + delta),
    end(how) {
      const tell = (text: string) => chat.sendSystemMessage({ threadId: turn.thread, text });
      if (how.outcome === 'failed') tell(`⚠️ ${how.error}`);
      if (how.outcome !== 'done') return;
      const summary = [...parts.values()].flatMap((part) => part.trim() || []).join('\n\n');
      if (summary) transact(() => putInPlace(turn, summary));
      else if (turn.compactsFrom) tell(`⚠️ ${agent} gave no summary, so nothing was summed up.`);
      // It keeps to itself what it made of it, so what was said stays in sight
      else tell(`${agent} compacted the conversation up to here.`);
    },
    think: nothing,
    use: nothing,
    pause: nothing,
    goOn: nothing,
    linkChanges: nothing,
    drop: nothing,
  };
}

function putInPlace({ id, thread, compactsFrom: from }: Turn, text: string): void {
  chatCommands.createMarkerMessage({ threadId: thread, text, turn: id, from });
  const cut = from && cutThread(thread, from, 'before');
  if (!cut) return;
  dropTurns(thread, cut);
  // The agents have them no more, and are told the summary instead
  for (const { id: summedUp } of cut.dropped) changeTurn(summedUp, { ref: undefined });
}
