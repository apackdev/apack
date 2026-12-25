# A pack is built from its files as they are

Status: accepted, 2026-12-23. It takes the place of [the native compiler's input boundary](native-compiler-input-boundary.md).

## Context

A build used to run from a sealed copy of the compiler, of Node and of every file it read, with a record of each read. That
caught one thing nothing else does: a file that is edited, read, and put back exactly as it was while the build runs. It also
let a build refuse native code that loads a library from outside the copies.

It took about 9,000 lines of source, more than that of specs, and the longest step of the checks, which needed a Linux
container. No record of the edit it guards against was found. The builds that did go wrong were put right by simpler means: a
new process for each build, hashes of what files hold in place of their times, a watch on each file, and a lock.

## Decision

- The installed compiler builds the pack in a process of its own, from the files where they are. Nothing is copied, and nothing
  stands between the build and what it reads or loads.
- A build holds the pack's lock, writes into `.apack/build`, and renames that over `dist` once all of it is done. One that fails
  or is stopped leaves the `dist` there was.
- The pack's files are hashed before the first stage and after the last, and one that changed in between fails the build, which
  names it. What the pack is built with is held the same way, as one hash: npm's record of the install, and the build of each
  package that is linked from a checkout.
- A module or a file that the build used and that is none of these inputs fails it as well, since no later build would notice a
  change to it.
- `dist` holds a receipt: the hash of the inputs, the options, and the revision of the output. It holds no path of this machine.
  A build whose receipt still matches does nothing.

## What it gives up

- An edit made and exactly undone while a build runs goes unnoticed.
- An edit by hand inside `node_modules` goes unnoticed at any time, because npm's record doesn't change with it.
  `apack pack build --force` builds again.
- A file outside the pack that the pack's own code opens with `node:fs` while it is built is not seen.
- Native code that the compiler or a plugin of it loads isn't looked at. It loads what it links to.

## When to look at it again

When a build was wrong in one of these ways, or when packs of people we don't know are to be built here. The second asks for
isolation by the operating system, which a record of reads never was.
