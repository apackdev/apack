# An agent is driven by the protocol its maker documents

Status: proposed, 2026-12-30.

## Context

The app runs the agents a person has installed, Claude Code and Codex. Each can be reached in two ways.

- **Its protocol for other programs.** Claude Code takes and gives lines of JSON (`--print` with `stream-json` both ways),
  and under them requests that go either way: a permission, an interruption, another model, the state of its servers.
  Codex has the same as its app server. Both are documented, with published types.
- **Its screen.** The program runs in a hidden terminal, and what it draws there is read and drawn once more.

[Pull request 390](https://github.com/apackdev/apack/pull/390) took the second way for Claude Code 2.1.302, to have the
dialogs in the chat that Claude Code draws only in a terminal. It shows what the way costs. The reading is bound to the
inside of one release, on one system, and is made again for each release and each system: from that one, of 2026-10-16, to
2026-12-24 there were fifty releases. One that nobody has looked at yet is driven by the protocol after all, so that has to
be good enough anyway. And all of it is for one of the two agents.

## Decision

- **The app starts the program the person installed, as it is**, signed in as they signed it in, and speaks the protocol
  its maker documents. It asks for no password or token of theirs, and keeps none.
- **The client is ours**: `be/agent-process.ts` of the feature `agents`, and a folder for each agent in `be/providers/`,
  written from the documentation and the published types. Claude's Agent SDK is not used: it brings a program of its own
  beside the one the person keeps up to date, and what it would save here is a few hundred lines.
- **Nothing rests on the inside of a program**: no name out of its bundle, no screen that is read, nothing put into it.
- **What only its own screen has stays there.** A session can be opened in a terminal of the app, and gone on with here.
- **A thing counts as there once the documentation or the published types name it, and a recording of the real program
  shows it.** The second is no formality: Codex took a request out of its protocol in 0.156.0 of September 2026, and the
  app went on asking for it, with every spec passing against a program of the tests that still answered. Three things of
  Claude Code's are exceptions, and being without one costs that one thing:
  - `model_usage_since_last_result`, by which a turn tells what it cost, is recorded, and neither names it. What they do name
    counts the session since it began, so a turn's own part can't be told once the session was gone on with elsewhere.
  - `usage_limit`, the limit of a plan that it waits for, and until when, is documented alone: nobody who records is signed in
    to a plan.
  - `ambient`, by which something in the background says that it is no work of its own, is documented alone too.
- **What is marked as experimental** is used only for a thing that can be missing without breaking another.

## What it gives up

- Teams of agents, which Claude Code has in a terminal alone.
- The dialogs its protocol hands to nobody, such as the ones that change its looks and its keys. For most of what the others
  are about, the app has or gets a place of its own.
- What is new can come to the terminal first.

Beside the protocol, Claude Code's files are read, for it has no request for what is in them: those it keeps its sessions in,
for what was said there and to give one a title, as its maker's SDK does; and its settings, skills and memory, whose places
it documents. A file that isn't as expected costs what was to be read from it, and no turn.

Some answers are still taken from the words of a text, for no field has them. Where the words change:

- How full a conversation of Claude Code is isn't known any more. This one goes with
  [the goal](../../goals/goal-agents-at-parity.md): a session that stays open says it in numbers.
- A session that an agent can't go on with isn't started afresh, and the person sees that as the error it is.
- So they do where *Everything* is forbidden to Claude Code. By its words it is started once more without that.
- Why Claude Code can't put files back is said in its own words, and no longer in the app's.
- A repository that the person told Codex not to trust is asked about once more, by the app. Codex keeps those words for
  others to know that by.

## When to look at it again

If the protocol loses something the app can't do without, or its maker stops offering it to other programs. And if the agents
come to speak one protocol that has a word for all of this: then one client would do for all of them.
