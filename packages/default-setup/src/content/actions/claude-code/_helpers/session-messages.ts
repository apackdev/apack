/** A Claude Code session's file, read back as the messages of a thread */

import type { SessionTranscriptEntry } from '#features/code/be/services/claude-code/sessions.ts';

export interface SessionMessage {
  text: string;
  sender: 'user' | 'assistant';
  forkable: boolean;
  /** The line's own id, which reverting, forking and rewinding name a point in the session by */
  context?: { cliUuid: string };
}

/** The fields read of a line that is something the user or the agent said */
interface SaidEntry extends SessionTranscriptEntry {
  uuid?: string;
  message?: { role?: string; content?: unknown };
}

/** What each line said, in order. A tool's result is a line of the user's with no text, and is left out */
export function sessionMessages(transcript: SessionTranscriptEntry[]): SessionMessage[] {
  return (transcript as SaidEntry[]).flatMap(({ type, uuid, message }): SessionMessage[] => {
    const context = uuid ? { context: { cliUuid: uuid } } : {};
    if (type === 'user' && message?.role === 'user') {
      const text = textOf(message.content);
      return text ? [{ text, sender: 'user', forkable: false, ...context }] : [];
    }
    if (type === 'assistant') {
      return [{ text: textOf(message?.content) || '(tool use only)', sender: 'assistant', forkable: !!uuid, ...context }];
    }
    return [];
  });
}

/** The text of a message's content, its tool calls and their results left out */
function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return (content as { type?: string; text?: string }[])
    .flatMap((block) => (block.type === 'text' && block.text ? [block.text] : []))
    .join('\n');
}
