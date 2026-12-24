// The line a message folds up to once the user has answered it.
import { blockRegistry } from '@apackdev/sdk/blocks';
import type { Message } from '../../entities.ts';
import type { BlockResponse } from '../types.ts';

/** The blocks a user answers. The first of these that a message has says how its answer reads */
const ANSWERED = ['approval', 'choice', 'text', 'question', 'file-picker', 'project-select'];

export function generateAsideText(message: Message, response: BlockResponse): string {
  const about = whatWasAsked(message);
  const context = about ? ` — ${about}` : '';
  if (response && typeof response === 'object' && 'cancelled' in response && response.cancelled) return `Cancelled${context}`;

  const block = message.blocks?.find(({ type }) => ANSWERED.includes(type));
  if (!block) return truncate(message.text, 80);
  const own = blockRegistry.get(block.type)?.be?.generateAsideText?.(block, response, context);
  if (own != null) return own;
  const said = answerInWords(block.type, response);
  return said ? said + context : truncate(message.text, 80);
}

/** In a few words: what the message says it is about, else the tool it is about, else what it asks */
function whatWasAsked({ asideContext, blocks = [], text }: Message): string | undefined {
  const propOf = (type: string, prop: string) => blocks.find((block) => block.type === type)?.props[prop];
  const tool = propOf('tool-input', 'toolName');
  return asideContext ?? (tool ? String(tool) : truncate(String(propOf('prompt', 'content') || text || ''), 50));
}

/** Nothing where the answer isn't of the kind that is given to such a block */
function answerInWords(type: string, response: BlockResponse): string | undefined {
  switch (type) {
    case 'approval': {
      if (typeof response !== 'object' || response === null || !('approved' in response)) return undefined;
      const reason = 'reason' in response && response.reason ? `: ${truncate(String(response.reason), 30)}` : '';
      return (response.approved ? '✓ Approved' : '✗ Denied') + reason;
    }
    case 'choice': {
      const chosen = Array.isArray(response) ? response.join(', ') : response;
      return typeof chosen === 'string' ? `Selected: ${truncate(chosen, 40)}` : undefined;
    }
    case 'text':
      return typeof response === 'string' ? `Replied: ${truncate(response, 40)}` : undefined;
    case 'question':
      return 'Answered';
    default: {
      const picked = typeof response === 'object' && response !== null && 'path' in response ? response.path : response;
      const path = Array.isArray(picked) ? picked[0] : picked;
      return typeof path === 'string' && path ? `Selected: ${truncate(path, 50)}` : undefined;
    }
  }
}

const truncate = (text: string, length: number): string => (text.length <= length ? text : `${text.slice(0, length - 1)}…`);
