# A pack says in TypeScript what it is made of

Status: accepted, 2026-12-23.

## Context

What a pack was made of stood in a manifest, a JSON file beside its code. The shipped pack's had 2,602 lines, with 292 paths
into 220 files. The app has to know a pack's features, what they store, their settings and the words on them without running
any of it, and that is what the manifest was for. But by then the app read those from the built pack, and the build imported
the pack's modules anyway.

So each fact was written once for a generator to read and again as code. A field had its type in one file, its index in the
manifest, its default wherever a row was made, and its words in a form. What a build generated repeated the manifest, and
about a thousand lines of the app compared the two. One ordinary feature, the prompts, took sixteen files and twenty keys of
the manifest.

## Decision

- **A pack's `pack.ts` exports `definePack({ … })`, and each feature is one `defineFeature({ … })` in
  `src/features/<id>/feature.ts`.** Everything a pack is made of is reached from there, and what isn't is no part of it.
  Features are listed by hand and not found by their folders, so one can be left out without being deleted. The build
  mentions a feature's folder that isn't listed.
- **A build reads `pack.ts` by running it, and writes the manifest from it.** The app goes on reading only what was built: it
  lists a pack, checks its names and draws its settings without running it. So a module of a pack defines things, and does
  nothing else when it is imported.
- **A thing is said once.** A field is one declaration, `text({ default: '', label: 'Title' })`. Its type, the check of a
  value, what a new row starts with, and the form with its words all come from it. Rows, settings and the parameters of a
  script use the same ones.
- **TypeScript works out the types, and no generator reads them.** What a build writes into `#generated/` only ties them to
  names: `ask('scribbles', 'save', …)` is checked against the function that will answer it.
- **What a window draws is named by its path.** So reading a pack loads none of it, the backend never does, and a window can
  leave a part until it is first drawn.
- **A feature is plain functions, `views` and `commands`.** One in which something goes on over time has a machine as well.
- **A pack names no other pack**, only its own features and the app's (`host/<feature>`).

## What it gives up

- Whoever can't run TypeScript learns nothing of a pack that isn't built, so [a site that lists packs reads their
  releases](packs-are-listed-by-their-releases.md). A text editor checks one by its types, and no longer against a schema.
- One module that fails when it is imported fails the whole pack. The build says which one, and why.
- Building a pack runs its code. That was so for what compiles content, and is so for all of it now.
- The ids of a pack, its features and its workers have to be written out as text, since the generated functions are made
  before anything runs. The build says so where one isn't.
- Types that are worked out from each other can go in a circle. So what a feature stores, its settings and its contracts are
  files that import nothing which leads back to `feature.ts`, and a function that another feature uses says what it returns.

## When to look at it again

When a program that can't run a pack's code has to read its source, or when a pack is to build on another and needs its types.
And when packs of people we don't know are built here: that asks for isolation by the operating system, as
[the plain build](plain-pack-build.md) says too.
