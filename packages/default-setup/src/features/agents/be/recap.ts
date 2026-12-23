// What was said in a thread, told in short: a recap for the user, and a name for the thread.
import type { EARS } from '#generated/ears.ts';
import { repository } from '#generated/repository.ts';
import type { ToolActivityEntry } from '#features/threads/be/types.ts';
import { askOnce } from './one-off.ts';
import { promptNamed } from './prompts.ts';

/** The most of it an agent is given, in characters: the end of it, for a thread that is longer */
const MOST = 400_000;

/** How long a name may be */
const TITLE_LENGTH = 60;

/** Sums a thread up for the user. Nothing where nothing was said in it */
export async function recapOf(thread: EARS.EntityId, signal: AbortSignal): Promise<string | undefined> {
  const said = saidIn(thread, { tools: true }).join('\n\n');
  if (!said) return undefined;
  const text = said.length > MOST ? `[What came before this is left out]\n\n${said.slice(-MOST)}` : said;
  return askOnce({ system: promptNamed('Recap System'), text, signal });
}

/** Makes up a name for a thread from what was said in it last. Nothing where nothing was */
export async function titleOf(thread: EARS.EntityId, signal: AbortSignal): Promise<string | undefined> {
  const said = saidIn(thread).slice(-10).join('\n\n');
  if (!said) return undefined;
  const system =
    'Generate a short, descriptive title (3-6 words, no quotes) for this conversation. Respond with ONLY the title text, nothing else.';
  const answer = await askOnce({ system, text: said.slice(-MOST), signal });
  const [title] = answer.replace(/^["'`]+|["'`]+$/g, '').split('\n');
  return title.length > TITLE_LENGTH ? `${title.slice(0, TITLE_LENGTH - 1)}…` : title;
}

/** What the user and the agents said, and with `tools` what those did, but for what was taken back or summed up since */
function saidIn(thread: EARS.EntityId, { tools = false } = {}): string[] {
  return repository.threadQueries.messages(thread).flatMap(({ sender, text, status, compacted, isCommand, blocks = [] }) => {
    // A command, and what came of it, is no part of the conversation
    if (compacted || status || sender === 'system' || isCommand) return [];
    const used = tools
      ? blocks.filter(({ type }) => type === 'tool-activity').flatMap(({ props }) => props.entries as ToolActivityEntry[])
      : [];
    return [
      ...(text ? [`[${sender === 'user' ? 'User' : 'Assistant'}] ${text}`] : []),
      ...(used.length > 0
        ? [`[Tools]\n${used.map(({ tool, summary, status: how }) => `  - ${tool}: ${summary} (${how})`).join('\n')}`]
        : []),
    ];
  });
}
