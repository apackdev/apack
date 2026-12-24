# Agent observation and attention

Status: **deferred.** Nobody works on it, and it has no goal, which is what would take it up. It authorizes nothing by
itself.

How the app could tell, of an agent that somebody runs in a terminal (Claude Code or Codex, started by hand), whether it
works, waits for the person or is done, **also when the agent doesn't say so itself**. It has to work with no window
showing the terminal, and without a hook in the user's own configuration of the agent.

This was one part of [the terminal runtime's refactor target](../archive/plans/terminal-runtime-refactor-target.md) of
2026-11-07, whose other parts are built. What it says of *herdr*, another program for running agents in terminals, rests
on [a review of its code](../references/evidence/herdr-terminal-architecture-review.md).

## What there is today

A program can say what it is doing with a sequence of its own, and Claude Code and Codex do ([what the broker keeps of
it](../references/broker.md#how-a-window-draws-a-terminal)). That answers a part of what follows for an agent that
reports, and nothing for one that doesn't. Nor is it known what Claude Code reports of a permission or of a finished
turn: when [both were tried](../archive/references/evidence/terminal-program-status.md), in November 2026, it was signed
out.

| In this design | Today |
|---|---|
| Which agent it is | The name in its report (`app`), compared with the program in front of the terminal. On Windows it isn't compared |
| Activity, readiness, and why it needs the person | What it reports: idle, working, done, failed, or blocked, with a permission, a question or a sign-in as the reason. Nothing is read from a screen, so an agent that reports nothing shows nothing |
| Where a statement comes from | Only `confirmed`: whether the program that a report names was the one in front |
| What the person hasn't seen | A report of done or failed that is newer than their last look. The next report takes its place, so no history of completions is kept |
| Transitions, and one place for what needs the person | A flow can start when a report changes (`terminal.status`), and [the app's list](../archive/goals/goal-needs-you.md) opens the terminal |
| `read`, `observe`, `explain`, `wait` | The broker can send the rows of a screen and what is above it (`FetchRows`), the text of a range (`TextOf`), the commands with their output, and wait for a text, a status, an idle shell or the end (`Wait`). The host offers a pack none of it, since nothing asked for it. `explain` is nowhere |
| Text submitted only to an agent that is ready for it | Nothing: what is written to a session is typed |

What it was to wait for is there. The broker holds every session with its screen, whether or not a window draws it, and
interprets what is printed in one place.

## Words

| Word | What it is |
|---|---|
| Process epoch | One run of one shell. A broker's session is that, and its id names it: a restarted terminal has another session |
| Agent instance | One run of an agent within a process epoch. A shell can start several over its life |
| Provider session, turn | The ids an agent's own provider gives a conversation and one exchange in it. Taking a conversation up again does not bring the old process back |
| Terminal revision | Which state of the screen a finding was made from |

## Identity, activity, readiness and outcome are kept distinct

Herdr's four-state model and unseen-idle `done` presentation are useful inspiration. Our model should keep independently
meaningful facts instead of turning them into a larger ambiguous status enum:

| Dimension | Proposed values and meaning |
|---|---|
| Process | Starting, alive, stopping, exited, lost |
| Agent activity | Unknown, working, awaiting input, idle |
| Readiness | Unknown, prompt ready, not interactive, suspended/background |
| Attention reason | Permission, question, authentication, startup/trust dialog, failure, or unknown |
| Last turn outcome | Completed, interrupted, failed, or unknown; also whether reported or inferred |
| User awareness | Last acknowledged completion/attention event per user, with presentation state per window |

Store evidence with source kind, adapter/rule version, process/agent epoch, source sequence, observed terminal revision
and a reason code. Prefer a categorical provenance such as `reported` or `inferred` over an invented numeric confidence
score. An explicit provider outcome can be stronger than a visual inference, but only for the lifecycle events that
provider actually reports.

An idle prompt is not proof that the preceding work succeeded. A shell exit is not successful agent completion. A
permission prompt is not permission to approve it. A provider conversation ID does not establish any of those facts by
itself.

## Observation pipeline

1. **Identify the agent instance.** Prefer an app-managed launch registration or scoped provider session report.
   Otherwise inspect the live foreground process/job using platform mechanisms. Track process start identity and job
   control; invalidate screen evidence when a replacement takes over. Support explicit launch hints for wrappers without
   treating an inherited name as authoritative.
2. **Collect bounded semantic evidence.** Read the canonical active screen/live tail, parsed title and progress, command
   markers and process facts. Detect against live state independent of user scrolling. Incremental VT parsing handles
   sequences split anywhere across chunks; do not regex raw PTY chunks.
3. **Classify evidence through an adapter.** Start with data-only Claude and Codex manifests with explicit regions,
   priorities, AND/OR/NOT gates and transcript-view exclusions. Bound regex/input complexity, compile rules once and
   associate every result with the adapter and observed revision.
4. **Reduce evidence in one place.** A pure reducer uses source capabilities, epochs and freshness to produce effective
   activity/readiness/outcome. Display metadata cannot take lifecycle authority. Duplicate/stale reports do not
   transition state. Loss of a signal becomes unknown or a retained explicitly stale observation, never a fabricated
   successful completion.
5. **Publish transitions and attention.** Emit a stable event ID once per meaningful transition, retain completion
   history independently of current state, and let clients acknowledge what they saw. A fresh working turn must not
   erase an unseen previous completion.

Use revision-triggered scheduling for screen work plus bounded process/liveness checks and explicit expiry deadlines. A
status timer must not repeatedly format the entire scrollback or inspect every process tree. Hidden terminals parse and
classify; they do not draw frames. Pin a coherent observation revision before extraction and discard results whose owner
changed while analysis ran.

## Evidence precedence

| Situation | Reducer behavior |
|---|---|
| Structured runner/provider emits an exact current turn event | Use it for the event dimension the adapter supports; retain explicit failure/interruption |
| Reporter sends only session identity | Associate the session; keep screen/process classification for activity |
| Known CLI shows a recognized live attention dialog | Mark inferred awaiting-input with rule/reason; do not answer it automatically |
| Known CLI shows positive working or ready evidence | Show inferred working or idle/readiness as supported by that rule |
| Known CLI has no matching rule or title is missing/static | Unknown; keep the last observation with age if useful, without announcing completion |
| Transcript viewer or agent suspended behind a shell | Do not classify historical/other-job text as live agent state; annotate observation limits |
| Provider reports conflict with fresh strong screen evidence | Apply the adapter's documented dimension-specific policy; surface a conflict instead of silently overwriting strong evidence |
| Process/agent instance changes | Invalidate old titles, reports, pending attention and source sequence ownership |

Herdr's `default_known_agent_idle_fallback` is the clearest behavior to reject. Its stabilization cap only delays that
inference. Our default should favor an honest unknown badge over a false finished notification or automated input into
an unrecognized approval dialog.

## Claude and Codex adapters

For manually launched interactive CLIs, borrow the shape of herdr's manifests: process-gated live regions, spinner/title
and footer evidence, explicit approval forms, transcript exclusions, queued-input handling and startup readiness
separate from turn completion. Treat each CLI version range as a tested compatibility claim; static titles,
reduced-motion output, narrow windows and optional OSC settings are required variants.

Add optional structured integration only when it demonstrably improves coverage. Herdr currently uses session-only hooks
for both Claude and Codex, and its history includes removing lifecycle hooks. Do not assume a `Stop` callback proves
final completion or a pre-permission event covers cancellation, denial, interruption and every return-to-work
transition. Validate the full lifecycle before granting authority. If a source cannot report a resolution, bound its
authority and reconcile with fresh evidence; merely expiring a timer must not mark the turn completed.

Where apack already launches an agent through a structured runner (the chat's agents), use its exact session/turn/tool
events. Future provider-protocol adapters may be stronger still, but switching a manually launched interactive CLI to an
API-driven client changes the product and is separate work. Current [Claude hook
documentation](https://code.claude.com/docs/en/hooks) and [Codex app-server
source](https://github.com/openai/codex/tree/main/codex-rs/app-server) provide candidate contracts to test, not proof
that a single hook mapping is complete for every installed version.

Integration setup must be explicit, scoped and reversible. Prefer per-launch/provider-supported configuration; do not
silently rewrite users' global agent settings. Use a tiny bundled reporter over local IPC rather than spawning Python
and parsing arbitrary transcripts for every state change. Reporter capabilities are session-scoped, carry a reporter
epoch/sequence, and grant no app API or other-session control. Terminal child code can still spoof its own status;
observation is not a security authority.

## APIs and user interface

Provide typed session `read`, `observe`, `explain` and `wait` operations. Reads name their source (active screen, recent
output, command output) and return revision, truncation and process epoch. Wait subscribes from a revision with
cancellation/deadline and explicit history-gap outcomes, rather than polling the renderer. A UI can show “awaiting
permission, inferred by Claude rule X” with a bounded explanation. Raw screen snippets remain on-demand diagnostics
because they can contain secrets.

Keep three actions separate: raw key input, bracketed paste and submit-text. Submit-text is an ordered request with a
known agent/process epoch and an explicit readiness requirement. Report admission, bytes written and observed execution
separately. If connection loss leaves a write outcome ambiguous, return that fact; never blindly resend a possibly
executed command. “Idle” alone must not cause an orchestrator to type into a session. Screen heuristics cannot make
automated approval safe.

## The first step, and what it has to settle

A pure reducer, bounded adapters for Claude and Codex, and the `explain` operation, over a terminal that no window
shows. It closes with a matrix of real scenarios of both programs, unknown where nothing matches, independence of where
a person has scrolled, stale sessions rejected, and explicit provenance for completion and attention. No global setting
is changed for the research.

It has to settle which versions and settings of Claude and Codex we can claim to observe, which dimensions stay inferred
or unknown, and what exact structured sources improve that without hiding missing transitions.

Who owns what: a service for observation has the adapters, the reducer, the provenance and the completion events. It
owns no pty and no DOM, and approves nothing by itself. What it observes is the broker's screen, never a window's. A
reporter gets a narrow capability and not the control of a terminal, and logs hold ids, sizes, revisions and reason
codes, never keystrokes, prompts or transcripts.

## Acceptance matrix

Use pinned real Claude/Codex versions and explicit terminal settings. Capture minimal redacted observations and expected
transitions, not an uncontrolled archive of user transcripts.

- Startup idle versus working with a visible composer; normal turn; queued follow-up; slow tool or network pause with no
  output; background task still active.
- Permission/question/authentication/trust dialogs, including allow, deny, Escape and Ctrl+C. A completion-like title or
  old prompt must not override an unresolved current dialog.
- Successful completion, cancellation, failure, reconnect failure, process crash and shell return. Unknown stays unknown
  where the CLI exposes insufficient evidence.
- Static titles, OSC disabled, reduced motion, narrow/short geometry, wrapping, transcript viewer, user scrolled into
  history, alternate screen, and concurrent terminals running different versions.
- Agent clear/resume/fork/compact and another same-kind process replacing it; subagent reports, duplicate/reordered
  reports, dropped lifecycle callbacks, job suspension and foreground return.
- A transcript containing approval/idle phrases, adversarial printed text and unrecognized new UI. None can grant
  permission or automatically satisfy submit readiness.

Test reducer/manifest mechanics with synthetic inputs and recorded-clock decisions. Separately test the shipped
Claude/Codex rules against a small reviewed corpus and live workflows; generic engine tests alone cannot prove agent
compatibility. Report false finished/ready/attention classifications, unknown coverage and detection latency for each
supported version/settings combination. A single aggregate accuracy percentage hides the mistakes that matter. The
release gate requires no false completion/readiness claims in the required adversarial cases; broader live accuracy
remains measured evidence rather than a universal guarantee.
