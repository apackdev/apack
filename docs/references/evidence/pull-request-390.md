# What pull request 390 had, and what becomes of it

[Pull request 390](https://github.com/apackdev/apack/pull/390), "Integrate pinned Claude Code native UI, prompts and
recovery", read on 2026-12-30 at its last commit, `85eeb8e096` of 2026-12-07. It changed 1,038 files in 1,047 commits since it
left master at `d1e50d7090`, where 2,111 have landed since then, the rewrite of the chat and the agents among them.

This is all it gave a person, by its description, its changelog and the names of the screens and services it added, with a
look at the code where a name said too little. It was not run. The phases are those of
[agents at parity](../../goals/goal-agents-at-parity.md), which owns what is still to be done, and what is left out is left
out for the reasons given there and in [how agents are driven](../adr/agents-by-their-own-protocol.md).

## Writing to the agent

| It had | What becomes of it |
|---|---|
| A field that was the program's own prompt, its text and cursor kept in step with a hidden terminal | Not taken over. The app has its own field, whose text is kept over a restart |
| Commands and skills offered by name: the person's, the project's, the program's | Phase 1 |
| `@` for a file of the project | Phase 4 |
| A suggestion of what to say next | Phase 6 |
| Pictures and files attached, and what was sent before brought back | Here already |
| Vim mode, an editor outside the app, key bindings, a status line of one's own | Left out |

## What the agent asks

| It had | What becomes of it |
|---|---|
| A permission with who asks and why, how far it reaches, and "remember" | Phase 4 |
| A dialog of its own for each kind: a file, Bash, PowerShell, a watch, the network of the sandbox, the script of a workflow | Phase 4, as one request that says what the agent says of it and shows what the tool is called with |
| Questions with previews, several at once, answered in own words | Here already, but for the previews: phase 4 |
| A countdown, after which the agent goes on without the answer | Left out. A question waits here |
| A plan read, changed by hand, sent back with words, or carried out with or without what was said before | Phase 4. Words and a new thread are here already |
| What an MCP server asks: a form, a link | Phase 5 |
| Offers and warnings: auto mode, more effort, a larger context, cost and credit | A limit that is reached is said from phase 1 on, and what is left of it from phase 8 on. Offers: left out |

## While it works

| It had | What becomes of it |
|---|---|
| Saying something meanwhile, several messages that wait, and taking one back | Phase 3 |
| Pause, which ends the turn and keeps the program | Phase 2, as Stop |
| Commands, agents and workflows in the background, with the output of each and an end to it | Phase 2 |
| The turn it begins when one of them is done | Phase 2 |
| Going into an agent that was started, reading what it says, and coming back | Phase 6 |
| Writing to that agent | Left out: the protocol names no way to. It is said to the agent that started it |
| Teams of agents | Left out |
| Steps of a kind in one line, and a long output kept whole | Phase 6 |
| Pictures that a tool gave | Phase 6 |
| What it draws in a terminal's cells, by itself or by what was added to it: panes, buttons, pictures | Left out |
| What it thinks | Here already |
| Formulas, and tables wider than the chat | Formulas: phase 6. Tables: phase 1, for they are cut off today |

## The conversation

| It had | What becomes of it |
|---|---|
| Rewinding the conversation, the files or both, and what that would change | Here already. What it would change, and what the agent's commands changed too: phase 7 |
| Shortening it, with words on what to keep, and a word when it happens by itself | Here already, but for that word: phase 1 |
| What fills it | Here already, and from phase 2 on without starting the program once more |
| Clearing it | Phase 1: `/clear` leads to a new thread |
| A question beside it | Phase 7 |
| Its sessions listed, resumed, forked, named and imported | Here already |
| Going on in a terminal, and coming back | Phase 2 |
| What it cost, to the cent | Phase 1 |
| A goal it works towards, and a recap for who comes back | Here already |

## What it is set to, and what it has

| It had | What becomes of it |
|---|---|
| Model, effort, fast mode and permission changed as it runs, auto mode and what that refused | Phase 4 |
| An editor for its settings, its environment variables and its permission rules | Phase 5 shows which rules hold and opens the file each is in. A setting is read and written by its name here already (`/config`) |
| Memory files | Phase 5 |
| MCP servers: their state, connecting again, signing in, and those of Claude Desktop taken over | Phase 5 |
| Pages that an MCP server brings | [Deferred](../../goals/goal-agents-at-parity.md#deferred) |
| Channels, by which a chat app writes into a session | Left out. From phase 8 on a flow has what it heard go to an agent in a thread |
| Plugins found, added, updated, turned off and removed | Phase 5 |
| Publishing one, and hints to add one or a language server | Left out |
| An editor connected to it | Left out, for the app is the editor. Lines of a file go to the agent from phase 7 on |
| Themes, and what else is of its looks | Left out. The app has its own |
| What an organization has set | The program goes by it in any case. The screens that show it: left out |
| Control of the screen and of the person's browser, Remote Control, sessions in the cloud | Left out |

## How it did it

| It had | What becomes of it |
|---|---|
| The program in a hidden terminal, with a module inside that told what it drew | Not taken over |
| Bindings to the inside of release 2.1.302, for macOS on Apple silicon and Linux, by the bytes of the program. Any other release or system got the documented protocol, and less | Not taken over |
| A session gone on with after its terminal was lost | Phase 2: one whose process went is opened again |
| The real program tried against a stand-in for the model on the same machine | [The recordings](../../plans/agent-sessions-that-stay-open.md#recordings-of-the-real-programs), from phase 1 on |
