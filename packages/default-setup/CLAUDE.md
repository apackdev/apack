# @app/default-setup

The pack the app ships: chat with agents, flows and scripts, pages, code and a browser. It is written as any pack is,
which [the authoring guide](../../docs/authoring-packs.md) explains, and it gets nothing that another pack doesn't:
**being shipped by the app is installation provenance, not a manifest privilege.** What follows is what is this pack's
own. Paths start at `packages/default-setup`.

## What is here

`pack.ts` lists the features in the order of their buttons. What one is made of stands in its
`src/features/<id>/feature.ts`.

| Feature | What it is |
|---|---|
| `threads`, `agents` | Chat: the conversations, their messages and what came of them; Claude Code and Codex, and the turns they take |
| `flows`, `scripts` | [What runs by itself](../../docs/references/flow-runtime.md), on an event or at a time; the actions and prompts that a flow and a person run |
| `pages` | Notes, documents and folders |
| `code` | The Code surface: files, editors and search, and all that is drawn of the three below, in its panels and tabs |
| `sourceControl`, `pullRequests`, `terminal` | Git, GitHub and terminals. None has a surface of its own |
| `browser` | The tabs and bookmarks of the in-app browser. Its pages belong to the main process |

Beside the features, `src/extensions/` has what several of them have a part in: the viewers of artifacts, the blocks of
a message, the editor's suggestions, the welcome screen, the tour and the help articles. `src/scripts/` has the actions
and prompts the pack ships and the services a script is given, `src/flows/` three flows to start from,
`src/content/pages/` [the pages it ships](src/content/CLAUDE.md), and `src/defs/` what the editors of scripts and queries
know by name. In `src/scripts/services.ts` those services are written out as types, for the scripts and their editor, and
`tests/features/scripts/services.spec.ts` holds them to the features'.

## Rules

- **Frontend components don't render untrusted text as markup**: a script in a window reaches everything the window can.
  Markdown goes through the editor's viewer (`TiptapEditor`, `mode="viewer"`), which draws no HTML that is in the text,
  and no component uses `v-html`.
- Models are called through `services.inference`. The pack has no model code and no `ai` package of its own.
- What a page links to is worked out from its text (`features/pages/projections.ts`), so nothing else is ever the only
  record of a link.
- What a person opens in the chat gives it its room back (`showChat()`), since they may have shut it. A thread that a
  flow or an agent opens leaves it as it is.
- An agent is a folder in `features/agents/be/providers/` and a line in its `index.ts`. It holds what is that program's
  own, and what is the same for each is the turn runner's (`turn.ts`). Every one passes the same suite,
  `tests/features/agents/be/providers.spec.ts`, against a script that speaks as the program does
  (`tests/_support/fake-agents`), so no spec needs the program, a sign-in or the network. A test run starts only the
  program that its settings name (`features/agents/be/programs.ts`), never the one of whoever runs it. What the real ones
  say is recorded (`tests/_support/recorded-agents`): a spec that plays the scripts by `agentsAtWork` fails where one says, or
  is told, what no real one was recorded with, and every recorded turn is said to the app once more. `npm run record:agents`
  makes the recordings with the programs that are installed on a Mac
  ([how](../../docs/plans/agent-sessions-that-stay-open.md#recordings-of-the-real-programs)): somebody runs it, no check does.
- What a feature wants written without a thread, a commit message for one, it asks with `askOnce`
  (`features/agents/be/one-off.ts`): in no session, and without a tool or a folder to look in.
- A terminal is a state of its own (`features/terminal/be/terminal.ts`), which outlasts its shell. [The
  broker](../../docs/references/broker.md) holds the shell, outside this process, so that a backend that starts again
  finds it as it was. **Stopping the backend ends no shell**, and neither does restoring a backup: one goes when the
  person closes or restarts its terminal, and at a start those go that no terminal has any more. What an agent runs is
  this pack's own child, and `onShutdown` ends it.
- A window draws terminals through `features/code/fe/utils/terminal-pool.ts` alone, which keeps each as it was drawn
  while it is out of sight. Lint refuses `@apackdev/terminal-view` in every other module of the pack.
- **What closes a terminal sends `terminal.CLOSE` to the terminals' state**
  (`features/code/fe/features/terminal/state.ts`), never the command `close`: that state asks the person first where the
  settings say so. A menu or a button takes its line from `useClosing`, whose name then ends with "…".

## The tour

`src/extensions/tour/` shows somebody new around, in a copy of the app that the main process makes for it
(`AppEnvironment.isTour`). `story.ts` says what it is about. `be/` fills the copy with made-up work and has a stand-in
answer in the place of each agent. `fe/` presses, types and says what is seen.

- **A stop shows something that an agent alone doesn't do**, by what happens and what comes of it. How to talk to one, and
  what a button is for, are left out.
- **There is one place to look at.** What a caption is `about` is the smallest thing that shows it: the card goes right
  beside that (`fe/place.ts`). A stop goes there by the shortest way, presses nothing that is open already, and points at
  what comes up far from the pointer.
- What it presses it finds by the name that a person reads there (`fe/walk.ts`). **A button that gets another name gets
  it there as well**: a stop that can't be shown is passed over, and `tests/e2e/ui/tour.spec.ts` fails.
- What a stand-in says of the made-up project is so: `tests/extensions/tour/stand-in.spec.ts` runs the project's code.
- What is done goes by one clock (`fe/clock.ts`), so a pause holds the pointer, the letters and the bar alike. The card
  goes on to its place, where it can be pressed.

## What changes by itself

**A file event is a hint, and whoever owns the truth says whether anything changed.** The watcher of a repository says
only that something may have changed and where. Git is then asked, and the windows hear of it when a part of the
repository differs from the last check. The watcher of the open files compares each with how it last looked. So an event
for nothing tells nobody anything, and no watcher has to be exact.

- An event the system never delivered is made up for by looking again when a change is likely. `code` is told
  `CHECK_FOR_EXTERNAL_CHANGES` when a window gets the focus, a command in a terminal ends, a program in one stops
  working, or an agent's turn ends. A new source of change sends that; **it adds no watch**.
- Git isn't asked while no window shows the repository. What happened meanwhile is looked at when one does.
- **A tree is watched with Node's own `fs.watch`, never by a native watcher library.** One earns its place by living
  through its folder being deleted as its watch closes, and by holding no watch afterwards ([what was
  measured](../../docs/issues/ISSUE-dev-loop-file-watching.md#code-map)).
- An open file has a watch of its own (`features/code/be/open-files.ts`), so no tree is walked for it, and one that git
  ignores is followed like any other.

## Git and GitHub

**One engine runs git: `@apackdev/git`, a package of its own.** It is handed how to run a process, in what environment,
and where to log (`APP_TIES`, `features/sourceControl/be/app-git-repository.ts`). What it leaves to the app is when to
fetch unasked, which branch a pull request is based on, and every word a person reads. Both halves are in [the git
engine](../../docs/references/git-engine.md).

- Why git failed is read in one place, the engine's, and travels as a code. Nothing here reads git's words.
- **A repository cannot make git run a program before the user trusts it.** The engine reads what the repository's
  settings and hooks would run without running it, and refuses every command there until the person has seen the list
  and said yes. That holds for the git the app runs, not for a terminal in the same folder, nor for what an agent runs.
- **An agent goes by nothing that a repository names before that either.** Its turn asks first (`agents/be/trust.ts`), and
  goes without for the rest of the thread where the person says no. So whatever starts an agent's program has the session
  from `inputOf` or `sessionFolderOf`, and a provider's `namedIn` names all that its program would run or be set to there.
  What changes there while a turn goes on holds from the next one on, which asks about it.
- **A discard keeps what it removes, and the panel offers it back** for as long as copies are kept. When no copy can be
  made, nothing is removed; a file too large to be kept is named before the person says yes.
- **Git signs in to GitHub with the app's own sign-in, given on each command and never written to a config.** The
  person's own helpers are asked first, and signing out has git forget it.
- What GitHub refuses comes back as a reason that the panel acts on (`GitHubApiFailure`), never as its words.

## Specs

A spec that draws a component is a `*.frontend.spec.ts`. It has a page and starts with no backend: it gives its
component what it reads (`startFeTestRuntime`), or draws over the backend itself, which `tests/setup.ts` brings when it
is imported before anything of the pack (`tests/_support/threads-window.ts` and `flows-window.ts` do). Every other spec
has the backend and draws nothing. Both run on the packages' `dist`, as any pack's do.

`npm run spec -- packages/default-setup/src/<file>` runs the specs a file reaches, `npm run typecheck:pack` checks the
types, and `npm run build:default-setup` builds the pack.
