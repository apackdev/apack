// The notes system's contract: what it receives, what its own children send it, what it sends its surface,
// and its context. It imports no machine: `#generated/state` takes it from here, and the type of every machine is
// worked out from that.
import type { IncomingNoteEvents, NoteAsks, OutgoingNotesEvents } from './types.ts';

export type Contract = {
  incoming: IncomingNoteEvents;
  outgoing: OutgoingNotesEvents;
  asks: NoteAsks;
};
