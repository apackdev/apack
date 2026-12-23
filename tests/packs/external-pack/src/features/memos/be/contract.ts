// The memos system's contract: what it receives, what it sends its surface and what it answers. Its own module, not
// the feature's types barrel: `#generated/types` star-exports that, and one `Contract` per feature would collide
// there. Codegen reads this without running anything.
import type { IncomingMemosEvents, OutgoingMemosEvents } from './types.ts';

export type Contract = {
  incoming: IncomingMemosEvents;
  outgoing: OutgoingMemosEvents;
  asks: { COUNT_WORDS: { args: { text: string }; answer: { words: number } } };
};
