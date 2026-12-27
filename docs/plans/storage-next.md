# What the data still needs

**Status: open.** The app, the tools and the shipped pack run on elmdb 3. This is what is left to do about the data, by
subject. Each part can be done by itself, and none waits for another unless it says so.

## The run history

The history is a database of its own, since what a run did has to stay when the step that caused it is undone. elmdb
refuses a write to one database while the thread is in a unit of another
([why](https://github.com/apackdev/elmdb/blob/main/docs/v3/api-decisions.md)), so nothing of a run can be recorded while
a unit of the app's data is open. Today each caller sees to that by itself: [the flows'
system](../../packages/default-setup/src/features/flows/be/system.ts) starts a run after the step that asked for it has
committed, and [the run's log](../../packages/default-setup/src/features/flows/run/history.ts) records a step's progress
after the unit it was told in.

What is left is to say that rule once, and to refuse what breaks it:

- **A run starts after the commit that asks for it.** An event told in a unit that is undone starts nothing.
- **"Run now" is asked outside a unit**, and is answered once the run is in the history.
- **Progress told inside a `transact` is recorded when that commits**, and dropped with it when it is undone.
- **The history refuses a write inside a unit of the app's data by name**, as a write outside a unit is refused
  (`WriteOutsideUnitError`), so that a caller reads what to do instead of an engine's error.

It keeps its own database and gets no thread of its own: an owner on another thread would let a step wait for its answer,
at the price of a queue, frames, a supervisor and a way for each of them to fail. Test it on two real databases: a run
started in a step that throws, progress in a `transact` that throws, a stop while a step still works, and a start after a
kill. Take the refusal out once to see its test fail.

## Backups and restoring them

- **One answer to what a backup holds.** The preview (`readBackupSummary`) goes by what `metadata.json` says, a restore
  (`readBackup`) opens the databases, and [the command's check](../../packages/tools/src/commands/db/backup-verify.ts) has a
  rule of its own for the media. A file in the place of the media folder passes the first two. Have one inspector, and let
  the preview, the check and the restore ask it.
- **Only what a backup brings is touched.** [Accepting one](../../packages/host/src/services/app-data.ts) ends the active
  runs of the history even when the backup holds none.
- **A restore that is cut short is put right at the next start.** The databases and the media are replaced one after the
  other, and what was there is kept beside them only until the process ends. Write down what is being replaced before the
  first of it is, as placing a pack does (`packages/host/src/packs/staging.ts`), and finish or undo it before anything is
  opened to write. End the process after each step in the test, and while it is undone.
- **A restore while runs are active.** The flows' system ends them when it hears that the data was replaced, which is after
  the restore, so until then a step of one may write into what was just put in place. Refuse the restore by naming the run,
  with its Stop, or end the runs first.
- **A folder that can only be read, after an app that was killed.** `apack db query` opens a database read-only. Whether
  it can when the last writer left a journal to replay is untested on a file system that takes no write.

## Machines on real data

`@apackdev/state` states what it needs of a store, and has run its conflict cases over one in memory alone. Run them over
elmdb 3 too: keys that are there and that aren't, a row put into a range that was read, a write that has nothing to do with
what was read, and a second process that writes between two steps. A machine of its next version starts a step on what may
not be on disk yet, so that version needs the cases for a lost end as well
(`transactWithReceipt(fn, { holds })` is what guards the next write).

## What a view tells when it can't read

A view that throws tells its window the message of the error and nothing else ([the views](../../packages/host/src/views/index.ts)).
So a window can't tell a failure that the next commit may mend from one that will not mend. Have what is delivered say which
it is, and test two views of which one fails and comes back.

## Reads that should cost less

The specs hold how often the app asks and how much it is answered ([storage
measurements](../references/storage-measurements.md)). Neither says how much the database looked at. elmdb counts that when it
is built with its feature `op-counts`, which its binding for Node doesn't offer yet. Offer it there, in no build that ships,
and run the app's own queries over it, one operation at a time, since the counters are of the whole process.

- **Adding a tool's use reads every earlier one of its block** (`writeToolEntry`), to see whether it is there and to give
  the next place. An index over the block and the tool's own id answers the first, and a count kept in the block the second.
- **What is in the trash is found by looking at every row of its type.** The engine keeps the rows of the trash apart, but a
  query can only ask for the others or for both. It needs a way to start from those alone (`onlyTrashed`), in elmdb.
- **A view runs again whenever any field of a row it read is written**, since a row is stored whole. So the tree of pages is
  read again at each save of a page's text. It answers the same, which reaches no window, and costs one run of 0.5 to 2.7 ms
  at 300 pages (2026-12-26, a busy Mac). Look at it again when somebody has thousands.
- **Many rows created in one unit cost more than their number**: 1,000 took 0.16 s, 4,000 took 1.1 s and 20,000 took 13 s
  (2026-12-26, a busy Mac). An import of a long history does that. Find out why before splitting it, in elmdb.
