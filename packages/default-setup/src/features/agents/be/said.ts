// What was said in a thread, as an agent is told of it that was not there: what was said with another agent since it
// last spoke, or all of it where its session is new.
import { buildTranscript } from '@apackdev/sdk/utils/pure';
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { namesOfAttached } from './references.ts';
import { turnsOf } from './repository.ts';
import { USER_SAYS } from './session-name.ts';
import type { AgentSession, Turn } from '../entities.ts';

interface Line {
  role: string;
  text: string;
  /** Its message's place in the thread */
  at: number;
  turn?: Turn;
}

/** What `turn` tells its session above the user's words */
export function toldBefore(turn: Turn, session: AgentSession): { unheard?: string; history?: string } {
  const lines = linesBefore(turn);
  if (lines.length === 0) return {};
  const history = [
    'You go on with a conversation the user had before. What was said in it:',
    transcriptOf(lines),
    `Go on from where it was left. ${USER_SAYS}`,
  ].join('\n\n');
  const unheard = session.ref === undefined ? [] : unheardBy(session.id, lines);
  if (unheard.length === 0) return { history };
  return {
    history,
    unheard: ['Since you last answered, this was said here without you:', transcriptOf(unheard), USER_SAYS].join('\n\n'),
  };
}

/** What the user told the thread's agents and what they answered, in order, up to a turn */
function linesBefore({ id, thread }: Turn): Line[] {
  const turns = new Map(turnsOf(thread).map((turn) => [turn.id, turn]));
  const messages = query
    .ids(thread)
    .out('contains', 'Message')
    .pick(['text', 'sender', 'status', 'isCommand', 'autoHide', 'references', 'turn'] as const);
  let lines: Line[] = [];
  for (const [at, { text, sender, status, isCommand, autoHide, references, turn: turnId }] of messages.entries()) {
    if (turnId === id || sender === 'system' || status || isCommand || autoHide) continue;
    const turn = turnId && turns.get(turnId);
    if (sender === 'marker') {
      // It takes the place of what it sums up: from a message on, or what the agent whose it is had heard by then
      const from = messages.findIndex((message) => message.id === turn?.compactsFrom);
      if (from >= 0) lines = lines.filter((line) => line.at < from);
      else lines = turn ? unheardBy(turn.session, lines) : [];
      lines.push({ role: 'assistant', text: `(A summary of what was said here)\n${text}`, at, ...(turn && { turn }) });
      continue;
    }
    const attached = namesOfAttached(references);
    const said = attached.length > 0 ? `${text}\n[Attached: ${attached.join(', ')}]` : text;
    if (said.trim()) lines.push({ role: sender === 'user' ? 'user' : 'assistant', text: said, at, ...(turn && { turn }) });
  }
  return lines;
}

/** The lines a session was not there for, and was not told since */
function unheardBy(session: IdOf, lines: Line[]): Line[] {
  // A turn that has no name of the agent's never got to it, or was dropped from what it remembers
  const isHeard = ({ turn }: Line) =>
    turn?.session === session && (turn.ref !== undefined || (turn.compacts === true && turn.compactsFrom === undefined));
  // What came before the last turn it took was told with that turn; shortening a session tells it nothing
  const last = lines.findLast((line) => isHeard(line) && !line.turn!.compacts)?.turn;
  const from = last ? lines.findIndex(({ turn }) => turn?.id === last.id) : 0;
  return lines.slice(from).filter((line) => !isHeard(line));
}

function transcriptOf(lines: Line[]): string {
  const { transcript, omitted } = buildTranscript(lines);
  return omitted > 0 ? `[${omitted} earlier message${omitted === 1 ? '' : 's'} omitted]\n\n${transcript}` : transcript;
}
