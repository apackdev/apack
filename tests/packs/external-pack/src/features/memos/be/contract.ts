// The memos system's contract: what it receives, what it sends its surface and what it answers. It imports no machine:
// `#generated/state` takes it from here, and the type of every machine is worked out from that.
import type { IncomingMemosEvents, OutgoingMemosEvents } from './types.ts';

export type Contract = {
  incoming: IncomingMemosEvents;
  outgoing: OutgoingMemosEvents;
  asks: { COUNT_WORDS: { args: { text: string }; answer: { words: number } } };
};
