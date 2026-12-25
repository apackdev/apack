# Whoever lists packs reads their releases, with the app's own reader

Status: accepted, 2026-12-24.

## Context

A site that lists packs has to say what is in one without running any of it. While a pack's manifest was a file that its author
wrote, the site took it from the pack's repository, and checked it against a copy of the schema that was here. Since
[a pack says in TypeScript what it is made of](packs-written-in-typescript.md), the build writes the manifest, and no repository
has one.

The copies had parted long before. The site had a reader of its own for a release as well. A day after that was written, a key of
`integrity.json` got another name here, and from then on the site refused every release there was. The checks of both passed,
because each had made its own examples.

## Decision

- **What an author publishes is a release, and what a pack says of itself is read from there.** A repository without one is
  listed by what GitHub says of it, and by nothing about what the pack has.
- **There is one reader, `@apackdev/pack-format`.** The app, the command line and whoever lists packs give it the three files of a
  release, and get what the pack has or the sentence that says what is wrong. What one takes the others take.
- **It runs without Node and without the app**, since a site may run where there is neither, and names no other package of ours.
- **The package holds a release**, which the command makes that makes every other. A reader's tests read that one, so a key that
  gets another name here fails there, as soon as the package is updated.
- **It is handed out as a file on a GitHub release of its own**, `pack-format-<commit>`, as the packages are that this app takes
  from other repositories. Whoever uses it names the commit's file, and has the hash of it in a lockfile. It isn't on npm:
  [what only outside authors need](outside-authoring-set-aside.md) stays set aside.

## What it gives up

- What a pack has can't be shown before its first release.
- A site knows the format of the package it was built with. When the format changes, the package has to be released and taken there
  before the site can read what was built since, and until then it refuses those, saying why.

## When to look at it again

When the SDK is on npm: then this package belongs there too. And when releases of a format that has changed have to be read beside
newer ones, which one reader for one format can't do.
