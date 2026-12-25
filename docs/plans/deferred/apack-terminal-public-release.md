# apack-terminal: public release (deferred)

Status: deferred by decision, 2026-11-12. Nothing here is started or scheduled. [The plan for the terminal's first
version](../../archive/plans/apack-terminal-v1.md), "that plan" below, is apack-only and does not include any of this.
It is carried out, and the app runs version 2 of [the broker](../../references/broker.md) since 2026-12-24.

The files named below are those of the broker's own repository, `spankyed/apack-terminal`, unless a link leads to one
here.

Why deferred: apack is the only consumer, and nothing outside this repository depends on the broker. Publishing
would add a support and compatibility burden with no user asking for it.

## What "public" would mean

Someone outside apack could install the broker and its view, build a client against the protocol, and rely on
version numbers meaning what they say.

## What it would take

Each item is a separate task when the time comes. Sizes are judgement, not measurement.

1. **A compatibility policy.** What counts as additive, what is breaking, when the protocol number moves, and the
   first version frozen as public. (Small.)
2. **A black-box conformance suite.** A language-neutral set of tests that drives the binary over the socket, so a
   client written by someone else can be checked against the same behaviour. Built from the existing binary
   test vectors (`node/wire-vectors-v2.json`) and the protocol document. (Medium.)
3. **A specification a stranger can read.** Today `docs/architecture/protocol.md` is internal prose. Public would
   need a reference that stands alone: every request and event, its fields, its errors, and the state machine
   for sessions and waits. (Medium.)
4. **A libghostty-vt anybody can build again.** Mostly done with version 2: the job that makes a release builds it from
   source for Linux and Windows (`.github/workflows/binaries.yml`), and nothing is made out of band. What is left is
   that the source is named by a commit and not by a release of Ghostty's. (Small.)
5. **Packaging.** The npm packages are published nowhere, though their manifests don't say `private`: a release of the
   repository has them as files, and the prebuilt broker of each platform is an optional dependency already. Public
   needs: all of them published to npm; semantic version tags; a changelog. The node package names no version of Node it
   runs on, and the view asks for 24.12: the two would need to agree. (Medium.)
6. **Signing and notarization.** A downloadable macOS or Windows binary needs signing. The app already has a
   packaging story; the broker's own binary needs to be covered by it. (Medium.)
7. **A security policy.** How to report a vulnerability, what the broker promises and does not promise. The app's own
   document says [marks are no boundary against local programs](../../references/vouched-shell-marks.md); that statement
   becomes public, and the broker's. (Small.)
8. **Documentation for integrators.** Quick start, examples in more than one language, and an explicit statement
   of what is stable. (Small to medium.)
9. **A second consumer.** A client that is not apack, used in CI or by a developer, which shows the protocol holds
   for someone who did not write it. (Medium.)
10. **Accessibility claims made public.** Only after somebody has gone through the terminal with a screen reader. The
    checklist for it is written
    ([evidence](../../archive/references/evidence/terminal-parity.md#phase-6--the-accessible-document-2026-11-12)), and
    has no result yet. (Small.)
11. **The Ghostty dependency's terms.** Confirm the license and stability terms of libghostty-vt before it is
    redistributed in a binary. The survey could not confirm whether its 1.0 release has a stable C ABI; that
    needs a primary source before public. (Small.)

## When to revisit

- Someone outside apack asks to use the broker or the view.
- The owner decides to publish.

Until one of those, do not start any of the items above.

## Relation to the plan for the first version

Nothing in that plan is wasted by this. Items 1 to 3 would be partly done by its work on recording format versioning and
the fuzzers. Nothing in that version should be built so that public becomes impossible; the plan's decision to freeze
nothing keeps that option open.
