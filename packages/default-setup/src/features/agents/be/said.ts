// What was said in a thread, as an agent is told of it that was not there: what was said with another agent since it
// last spoke, or all of it where its session is new.
import { buildTranscript } from '@apackdev/sdk/actions';
import { EARS, query } from '#generated/ears.ts';
import { namesOfAttached } from './references.ts';
import { turnsOf } from './repository.ts';
import type { AgentSession, Turn } from './types.ts';

interface Line {
  role: string;
  text: string;
  turn?: Turn;
}

/** What `turn` tells its session above the user's words */
export function toldBefore(turn: Turn, session: AgentSession): { unheard?: string; history?: string } {
  const lines = linesBefore(turn);
  if (lines.length === 0) return {};
  const history = [
    'You go on with a conversation the user had before. What was said in it:',
    transcriptOf(lines),
    'Go on from where it was left. The user now says:',
  ].join('\n\n');
  const unheard = session.ref === undefined ? [] : unheardBy(session.id, lines);
  if (unheard.length === 0) return { history };
  return {
    history,
    unheard: ['Since you last answered, this was said here without you:', transcriptOf(unheard), 'The user now says:'].join('\n\n'),
  };
}

/** What the user told the thread's agents and what they answered, in order, up to a turn */
function linesBefore({ id, thread }: Turn): Line[] {
  const turns = new Map(turnsOf(thread).map((turn) => [turn.id, turn]));
  const messages = query
    .ids(thread)
    .out(EARS.RelKind.CONTAINS, EARS.Entity.Message)
    .pick(['text', 'sender', 'status', 'isCommand', 'autoHide', 'references', 'turn'] as const);
  let lines: Line[] = [];
  for (const { text, sender, status, isCommand, autoHide, references, turn: turnId } of messages) {
    if (turnId === id || sender === 'system' || status || isCommand || autoHide) continue;
    const turn = turnId && turns.get(turnId);
    // A summary takes the place of what the agent whose it is had heard by then
    if (sender === 'marker') lines = turn ? unheardBy(turn.session, lines) : [];
    const attached = namesOfAttached(references);
    const said = attached.length > 0 ? `${text}\n[Attached: ${attached.join(', ')}]` : text;
    if (said.trim()) lines.push({ role: sender === 'user' ? 'user' : 'assistant', text: said, ...(turn && { turn }) });
  }
  return lines;
}

/** The lines a session was not there for, and was not told since */
function unheardBy(session: EARS.EntityId, lines: Line[]): Line[] {
  // A turn that has no name of the agent's never got to it
  const isHeard = ({ turn }: Line) => turn?.session === session && (turn.ref !== undefined || turn.compacts === true);
  // What came before the last turn it took was told with that turn; shortening a session tells it nothing
  const last = lines.findLast((line) => isHeard(line) && !line.turn!.compacts)?.turn;
  const from = last ? lines.findIndex(({ turn }) => turn?.id === last.id) : 0;
  return lines.slice(from).filter((line) => !isHeard(line));
}

function transcriptOf(lines: Line[]): string {
  const { transcript, omitted } = buildTranscript(lines);
  return omitted > 0 ? `[${omitted} earlier message${omitted === 1 ? '' : 's'} omitted]\n\n${transcript}` : transcript;
}
