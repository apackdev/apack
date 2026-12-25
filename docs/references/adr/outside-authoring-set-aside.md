# What only outside pack authors need is set aside

Status: accepted, 2026-12-23.

## Context

Every pack there is belongs to this repository's owner. Nothing was published to npm, and no registry can be asked for a pack by
its name. Around the pack format stood what an author somewhere else would need all the same: packages made ready for npm, a
report of every public type, checks from outside the checkout, eleven guides, a command that releases a pack. Each change of how
a pack is written had to be made there again.

## Decision

It is taken out, and git keeps it. What a pack in this repository uses stays: the pack format and what loads it, `apack pack`
from `init` to `export` and `install`, the test harness, packs that are built and run in the real app as fixtures, and the checks
of the packaged app (one copy of what must be shared, the notices).

| Taken out | By |
|---|---|
| The reports of the packages' API and of a pack's generated types | `2cdda5a9a4` |
| npm: the packages' versions, their publisher, the checks of what it would publish, the oldest TypeScript a pack may use | `54442e1469` |
| The checks from outside: a pack made in an empty folder from packed packages, and a fork of the shipped pack | `1d802bdda1` |
| The guides for authors. One guide takes their place | `c912b1bc06` |
| `apack pack release`, a new pack's release workflow, and what a pack's build made for packs built on it | `dcc25001a4` |

`git show <commit>^:<path>` prints any of it as it was.

One package is handed out all the same, for reading packs and not for writing them:
[the pack format](packs-are-listed-by-their-releases.md), as a file on a GitHub release.

## What it gives up

- A change of the packages' public API is not shown as a difference in a review.
- Nothing proves that a pack works away from this checkout.
- The `default-setup` repository can take its packages only from a checkout older than this.

## When to look at it again

When somebody else is to write packs. The order then is: packages on npm
([the deferred plan](../../plans/deferred/npm-and-homebrew-distribution.md)), the checks from outside, and a pack's release, for which
[the list of what it needs](../../archive/plans/external-pack-release-readiness.md) is kept.
[A shipped pack with a repository of its own](../../goals/goal-independent-default-setup.md) needs the first of these too.
