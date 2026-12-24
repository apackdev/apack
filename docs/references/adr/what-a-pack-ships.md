# What a pack ships stays the pack's until a person changes it

Status: accepted, 2026-12-23. It takes the place of [applying a pack's
content](../../archive/plans/pack-content-apply.md) for everything but rows of a pack's own kinds.

## Context

A pack ships actions, prompts, flows and pages. All of them were written into the database whenever the pack came with others
than before, and what a person had changed had to survive that. So the app merged three versions: what it had written last,
what the pack ships now, and what is there. This took a record with a hash for each part of each row, a writer for each kind
of row, a policy for what both sides had changed, and a page on which the person settled it. And a flow was many rows, one for
each of its steps.

Most of that copied a pack's code into rows for people who never changed any of it. Leaving it in the pack, as the defaults of
settings are, had been looked at and was closed then, because the engine ran rows and the editors opened rows.

## Decision

- **The scripts and flows that a pack ships are code of the pack, and have no rows.** What can be run and opened is what the
  packs ship and the person's rows together. Nothing is applied: an update is there as soon as the pack's new code is.
- **The first change makes a row, which takes the shipped one's place.** It holds the whole script or flow as the person has it,
  under the id everything knows it by (`<pack>/<id>`), and keeps what it was made from. So it can be shown beside what they
  began with and beside what the pack ships now, and deleting the row gives back what the pack ships. A shipped flow that was
  only turned on has a row too, and what runs is still what the pack ships.
- **Pages are rows from the start**, because a person writes in them, moves them and links to them. Of each the app keeps one
  hash, of what it wrote last. A page that still has it follows the pack, and any other is the person's. One they deleted
  stays deleted. Both can be asked back.
- **Nothing is merged.** A thing is the pack's or the person's, and is so whole: a script with the inputs of one version and the
  text of another works in neither.
- **Only rows of a pack's own kinds are still applied**, where a pack ships them as files (`content` in `pack.ts`), and
  by the same rule: a row of which the person changed any field is theirs from then on, the whole of it. The pack's
  newer version is offered to them where the pack asks for that (`onUserEdit: 'offer'`), and nothing is written over
  theirs unless they ask for it. No pack that comes with the app ships any. Other rows a pack needs are written by its
  code, when it starts (`onInit`) or by a migration.

## What it gives up

- A script or flow that a pack ships can be changed and reset, and a flow left off, but neither can be deleted.
- What a pack repairs in a script doesn't reach a person who changed that script. It says when it is opened that there is a
  newer one, and shows both, but taking the repair over is up to them, and nothing lists the scripts this is so for.
- For rows of a pack's own kinds the app still has what applies them, the record of what was written with it, although
  no pack that comes with the app uses it.
- The id of a shipped script is for good. If the pack ships it under another, what a person made of it stays behind as one of
  their own.

## When to look at it again

When a pack ships many things that people change one by one and that are neither scripts nor pages, or when the same data is
to be changed on two machines, which needs a merge whatever a pack ships.
