# Streamed reply writes

Status: active, with one thing left: [the fold](#what-is-left-the-fold), which is to be measured before it is changed.
Scope: how an agent's reply reaches the store of messages while it is still being written.

## What holds

The writer of a reply is `packages/default-setup/src/features/agents/be/reply.ts`.

- **Two clocks.** The windows are sent what is new at most every 80 ms (`FEED_MS`), and the row gets it every 250 ms
  (`ROW_MS`), as a piece of its own. So a window that opens in the middle of a reply is shown a row at most 250 ms
  behind. The whole text is written once, at the end.
- **Each tool is a row of its own**, written as it starts, as it changes and as it ends. All of them are folded into
  their block once the reply is over.
- **What a reply costs to keep is held by `reply.spec.ts`**: what the writer asks to be written stays under five times
  what is left in the end, for a text of 36,000 characters and for a turn of a hundred tools. It counts what the writer
  asks for, and so none of the folds below. `storage-writer.spec.ts` bounds the reads and writes of one piece, of the
  fold and of 33 pieces together.
- **Text that is still being written is not in the text index until a fold.** A search misses at most the last 31
  pieces, about eight seconds. To index each piece would index the growing message again with each of them.

## What is left: the fold

Once a text has 32 pieces (`TEXT_SEGMENTS_BEFORE_COMPACTION`, `features/threads/be/repository/index.ts`), they are
folded into the message's own field. That writes the text so far again, whole, and has its words indexed again. A reply
that is written for three minutes folds 22 times, and so writes about eleven times its length by folds alone. That is
reckoned, not measured.

Measure a long reply first, by what is written and by the CPU it takes. If it is worth changing, there are two ways: a
larger threshold, which leaves more of the end unfound by a search, or a fold at the end alone, with the text index
reading the pieces.

## Not asked for: a durable commit for each piece

A piece is committed as it is written, and group commit has it on the disk within a second. So a crash of the app loses
what came since the last piece, and one of the computer up to a second more. A commit can be made durable by itself
(`transact(fn, { durable: true })`). What that would cost for each piece of a reply was never measured here.
