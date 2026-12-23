// What the flows are told of the chats, so that the user's own can act on it. No chat waits for one.
import { afterCommit } from '@apackdev/sdk/ears';
import type { EARS } from '#generated/ears.ts';
import { tell } from '#generated/events.ts';
import type { MessageReferences } from '#features/threads/be/types.ts';
import type { AgentRequest, Turn } from './types.ts';

interface OfTurn {
  threadId: EARS.EntityId;
  turnId: EARS.EntityId;
  /** The agent, by its id */
  agent: string;
}

/** What the user said, by the thread and the message it is in */
interface OfMessage {
  threadId: EARS.EntityId;
  messageId: EARS.EntityId;
  text: string;
  /** The agent it was said to, by its id, and whether that one is to plan */
  agent: string;
  plan: boolean;
  references?: MessageReferences;
}

export interface ChatEvents {
  'user.message': OfMessage;
  /** `text` is what followed the command's name */
  'user.command': OfMessage & { command: string };
  'agent.turn.started': OfTurn;
  'agent.turn.asked': OfTurn & { request: AgentRequest['kind'] };
  'agent.turn.ended': OfTurn & { outcome: Turn['state']; error?: string };
  'thread.fork': { sourceThreadId: EARS.EntityId; sourceMessageId: EARS.EntityId; newThreadId: EARS.EntityId };
  'thread.revert': {
    threadId: EARS.EntityId;
    messageId: EARS.EntityId;
    kind: 'revert' | 'rewind' | 'summarize';
    deletedMessageIds: string[];
  };
}

/** Tells the flows of something, once what is written now is kept */
export function tellFlows<Name extends keyof ChatEvents>(eventType: Name, payload: ChatEvents[Name]): void {
  afterCommit(() => tell('brain', { type: 'TRIGGER_BRAIN_EVENT', eventType, payload }));
}
