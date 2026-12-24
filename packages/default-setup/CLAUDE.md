# Default Setup

The pack the app ships, with everything it needs out of the box: features (what each stores, its backend and its page), content, flow steps, artifact viewers, message blocks, tiptap extensions and settings.

`pack.ts` says what the pack is made of: it lists the features, and what belongs to none of them. Each feature says the same of itself in its `feature.ts`. Both are ordinary modules, so a part is an imported value the compiler checks, and only what a window loads is named by its path, from the file that names it. `apack pack build` runs `pack.ts` to read all this, so importing a module may do nothing but define. Being shipped by the app is how the pack was installed, not a privilege.

## Package structure

```
pack.ts                    # definePack: the features, content, help, DSL types, text editor extensions, start and stop hooks
src/
  __generated__/           # Written by the build, typed from pack.ts and the features — do not edit
    ears.ts                # query, create, upsert, write, transact… over this pack's entities, relations and roles; PackShapes
    events.ts              # tell, ask, broadcast, sendToWindow, sendToSurface, emitFlowEvent, by the features' names
    settings.ts            # settingsOf(feature), packSettingsOf(group), ownSecrets
    state.ts               # state(): a machine whose calls, loads and follows are typed with this pack's features
    fe.ts                  # useFeature, useState, provide, useSettings, usePackSettings, useAppSettings, openSurface
    ref.ts                 # packId, and ref(name): the name a feature has in the app
    pack-entry-fe.ts       # What a window loads of the pack
  settings.ts              # The settings no feature owns (`assistant`)
  defs/                    # DSL type definitions (action.ts, prompt.ts, database.ts)
  features/                # A folder per feature
  extensions/              # What several features have a part in
    artifacts/             # Artifact types and their viewers (artifacts.ts lists them, for threads)
    blocks/                # Message blocks, display and input (blocks.ts lists them, for threads)
    steps/                 # Flow steps (steps.ts lists them, for flows)
    tiptap/                # Text editor extensions (reference suggestions, viewer decoration)
    app/                   # Welcome screen app extension
    help/                  # Bundled Markdown help articles
  replaced/                # What the shipped scripts and the steps still take by name. Each file says what it waits for
  content/                 # Content sources: actions, prompts, flows, pages
```

## Features

Each feature lives in `src/features/<id>/`, and `pack.ts` lists it. The doors read the first four of these files by name, so they are called that:

- `entities.ts` — what it stores, with its relations and roles. An entity is exported under its type's name, as the value and as the type of a row
- `settings.ts` — what can be set: a field for each setting, with its default, and a `label` and a `help`, from which the app draws the form. `settingsLayout` in `feature.ts` says the form's parts, one of which can be a component of the feature's (`fe/features/github/GitHubAccount.vue`), whose `fields` are the settings it draws, by which a search finds it
- `be/contract.ts` — what its system answers, takes, sends and holds (`asks`, `incoming`, `outgoing`, `internal`, `context`). It imports no machine: `#generated/state` reads it to type every machine of the pack
- `fe/contract.ts` — the state its surface publishes and the events others may send it (`inbox`). It imports no machine either, and no other feature
- `feature.ts` — `defineFeature({ … })`: the parts above, its views, system, services and designation, and its surface: label, icon, state, components
- `be/system.ts` — its `@apackdev/state` system
- `be/repository/` — `<name>Queries`/`<name>Commands`: its reads and writes of EARS data. The rest of the pack imports them from here
- `be/services/` — modules that each export a `<key>Service` object (see Services)
- `be/types.ts` — types that aren't an entity's
- `fe/state.ts` — its surface's `@apackdev/state` machine, the default export, as of every module a window loads
- `fe/chrome.ts` — its surface's breadcrumbs and context menu, per state
- `fe/canvas/` — Main view components
- `fe/references.ts` — which of the feature's things are linkable from an editor, and how (if applicable)
- `fe/settings/*.vue` — a part of its settings page that is more than a form can draw, named in the `settingsLayout` of `feature.ts`

`pack.ts` `features` lists them. A folder with a `feature.ts` that `pack.ts` doesn't list isn't part of the pack yet, and the build says so. What looks into the app itself is the host's: the Developer page (its data and its log) and the pages of Settings.

Settings persistence, validation and app preferences belong to the host (`host/settings` in
`@apackdev/host`); the renderer supplies the Settings view. This pack declares its shared assistant
name in `src/settings.ts`, stored at `packs['default-setup'].assistant`. Each feature declares its
fields and defaults in its `settings.ts`, stored under its fully qualified feature ref. The app draws the form
from them (`SchemaForm`, `@apackdev/ui`), so a new setting gets its row by having a `label` and a `help`
there. One that a person doesn't set, such as the folder opened last, is `readOnly: true`, and has no row.

Backend code uses `settingsOf('<feature>')` or `packSettingsOf('<group>')` from `#generated/settings.ts`;
components use `useSettings('<feature>')` or `usePackSettings('<group>')` from `#generated/fe.ts`. App
preferences follow the SDK `AppSettings` contract at `app`, with host-owned defaults and validation.

Default surface is Threads.

Frontend components don't render untrusted text as markup: script injected into the app window reaches everything it can, the backend included. Markdown renders in a Tiptap viewer (`mode="viewer" variant="chat"`, which renders no raw HTML); `v-html` takes only the output of a function that escapes its input (`escapeHtml` from `@apackdev/sdk/utils/pure`, as `highlightSearchTerm` and `highlightMatches` do).

## Systems

A feature's `system` is the machine its `be/system.ts` exports.

Code names a system by feature id, and reaches another system with the typed `tell(name, event)` from `#generated/events`, never its actor. A system is typed with its `be/contract.ts` (`SystemOf<Contract>`, `@apackdev/sdk/define`) and goes by its feature's id. Its feature's `designation` is a role, not a name: it need not equal the feature id, and every one default-setup declares happens to.

- **A system that can't end at once returns a promise from its cleanup** (`setup: () => () => engine.close()`), and the pack from its `onShutdown`: the app waits for both before it closes the database, and for `onShutdown` before a reset empties it ([what is waited for](../apack-host/src/packs/runtime/CLAUDE.md#boot-sequence-in-the-apis-runtimeindexts)).
- **Register independent backend domains as headless system-only features** (a `feature.ts` with a `system` and no `surface`) so multi-panel surfaces `load`/`call`/`ask` sibling systems directly over `PackNet` instead of routing dozens of asks through one parent delegation wrapper.
- **Address started frontend child states directly in Vue** with `useState(() => child('...'))` (`#generated/fe.ts`) and call `send(...)` on the child directly — never forward child UI events through a parent trampoline. Scope `calls` and `{}`-arg `follows`/`loads` to the substate that owns their lifetime, and gate field-dependent `follows`/`loads` with `if (!id) return` in `args`.

## What a system sends a surface: data is a view, a result is an ask's answer, news is a broadcast

**A system sends a surface three kinds of thing, and each has one channel.** Which kind an event is decides how it
travels; getting that wrong is where every bug of this class came from — a terminal opened in every window, a flow
navigated every window, six features announced an import to windows that had not run one.

| the kind | the channel | who hears it |
|---|---|---|
| **data** — what the feature stores, as a window shows it | a **view** (`follows` in machine, `useView` in components) | the window that follows it |
| a **result** — the answer to one window's read, write or command | an **ask** (`asks` in the contract, answered by `answers`, or a command) | whoever asked, on the ask's own channel |
| **news** — something happened that every window should know | `broadcast` | every window |

**Data is a view.** A feature declares its reads (`be/views.ts`, `views` in its `feature.ts`); a window
subscribes with its arguments and is sent each changed result, and nothing that writes says who is looking. No
system broadcasts rows, and no surface keeps a copy it patches from events. The worked examples here: prompts and
actions (`list`, `byId`), flows (`list`, `graph`), pages (`tree`, `byId`, `recent`, `search`, `trash`) and threads
(`threads`, `detail`, `chat`, `message`, `artifacts`). Every place that lists threads asks the one view `threads`, each with
its own filter, order and limit.

- **Read what the window shows, and no more.** A view re-runs when anything it read changes. The threads chat page
  lists its messages by id and reads no message's content, so a streamed reply re-runs that message's view alone;
  the tree of pages reads no page's text, so typing in a page re-runs nothing but that page's view.
- **A view reads the engine and nothing else.** What is on disk (a linked folder in Pages) or in the run history (a
  brain run's tree) is not a view: it is asked for, and its answer is a result. The page of such a folder counts what
  is made, renamed, moved or deleted in it from here (`fileChanges`), so the windows that show it ask again.
- **Arguments come from the window.** A view that read the settings would not re-run when they change, so the bar of
  recent threads gives the view its limit and order out of the settings the window follows.
- **An editor buffers `follows` updates behind its own writes**: it applies an edit optimistically, holds incoming
  `follows` snapshots while any write ask is unanswered, and applies the buffered server state (or rolls back on
  refusal) when the last write settles. Every write such a surface records must be answered, a refusal included. The
  commit panel does the same over a list it fetches: a staged file moves on the click to where git will list it
  (`@apackdev/git/staging`), and no status is shown until the write is answered.
- **Surfaces follow their state-driving views directly in machine `follows`**: views whose results feed machine data
  (actions, prompts, flows, threads) live in `follows` rather than bouncing through component `useView` watchers.
  Component-level `useView` is reserved for leaf UI display (such as live search popovers or trash dialogs)
  that never sends synthetic `*.READ`/`*.LOADED` events back into a machine.

**A result is an ask's answer.** Whatever a window or another system needs an answer to — a fetch, a write a surface
holds its views behind, a command whose outcome the user is shown — is declared in the system's contract under `asks`,
with what it takes, what it answers with and the kinds it may fail as, and answered by the system's `answers` handlers
(`@apackdev/state`): a handler returns its answer and throws its refusal, so no path through it leaves the asker waiting,
and the window that asked hears it and no other. `packages/apack-sdk/src/events/ask.ts` is the reference, and threads the
worked example. A feature whose `feature.ts` has `commands` declares none of that: a command takes one object and answers
what its function returns, in one write unit. Pages is the worked example of those.

- **A refusal the asker can act on has a kind**, declared under `refuses` and thrown with `refuse(kind, message, data)`,
  and a surface branches on `failure.kind`, never on the wording: a page's editor offers to compare the two texts when
  it was `changed` in another window, the settings form shows a change's `refused` problems. Anything else a handler
  throws is `failed`, and
  an ask nothing took — the system is not running, or its state does not take the ask — is `unavailable`, which the
  bus answers itself.
- **An ask nobody waits on still does its work.** An action opening a thread, an applier writing a setting: the
  handler runs, a failure is reported, a success goes nowhere. One whose outcome every window must hear when no window
  asked broadcasts it where `currentClient()` is absent: threads shows every window a thread a flow started, and the
  window that started one itself opens it from its answer.
- **What comes before the answer is the ask's own too**: `progress(update)` from the handler's scope reaches whoever
  asked and nobody else, a search's results as it finds them or a push's progress. The answer still says how the whole
  ask ended.
- **An ask is answered on its own channel, whenever and wherever it was made**: in a machine's `calls` or `loads`, in
  `ask` from `#generated/events` after an `await`, in a timer. So an answer needs no field to say what it answers, and
  no event declares one. An asker that is gone, its window closed or its surface stopped, has left what it asked, and
  the handler's `signal` says so.
- **An ask is asked, and never told.** `tell` takes a system's events alone: telling one an ask by name is a compile
  error in a pack, and nothing runs where a name arrived as data.
- **A spec that drives an asking machine gives its window a port** which keeps what the machine asks until the case
  answers it (`tests/features/code/fe/_support/asks.ts`); one driving a whole system through `startApp` asks with
  `app.ask`, which resolves to the ask's `Outcome`. `answered(app.ask(…))` is its answer and `refused(app.ask(…))` why it
  was refused (`tests/_support/asks.ts`), each failing the case on the other.
- **A flow answers by the window's connection.** A flow run is started by an event, so an action has no ask to answer.
  The system that starts the flow is asked by a window, so it puts that window's `currentClient()` in the brain event's
  payload, the flow maps it into the action's params, and the action answers that window alone with
  `services.emitter.sendToWindow(client, surface, event)`. An action with no `client` fails saying nobody asked; it never broadcasts.

**News is a broadcast, and carries what happened rather than the rows it touched.** The brain's state
(`BRAIN_STARTED`, `BRAIN_PAUSED`), the repository changed (`repository.CHANGED`, on the watcher and on a write alike), the
code surface's directory moved (`BASE_DIRECTORY_CHANGED`), a thread a flow started, which every window shows
(`SHOW_THREAD`). Nobody asked for it. A **feed** is news too: a terminal's output and a brain run's
`RUN_NODE_SPAWNED`/`RUN_NODE_UPDATED` patch what a window already holds, as streaming tokens would.

**Git is run by one engine, which is a package of its own: `@apackdev/git`.** It runs every git process and keeps
the picture of one working tree, in a repository of its own whose release the pack depends on (`@apackdev/git`)
([the git engine](../../docs/references/git-engine.md)): its files named below are that repository's, under
`src/` and `tests/`. `apack pack build` bundles it into the pack's runtime, and its `@apackdev/git/staging` entry,
which imports nothing of Node's, into the frontend. It has no dependencies and is handed how to run a process,
the environment git starts from and where to log (`RepositoryTies`). What the app decides stays with the app,
over the engine's reads (`sourceControl/be/app-git-repository.ts`): when to fetch unasked, which branch a pull
request is based on, a file as a data URL, and the words a failed push or pull is said in. What crosses the bus are
the engine's own types, and those of `sourceControl/be/types.ts` for what is put together of several reads.

**What is done to a repository is a command, and names the folder it is for** (`sourceControl/be/commands.ts`). The
folder is the Code surface's to choose, so nothing here holds "the repository": `repositories.ts` holds one engine per
folder for as long as somebody works on it, and an answer is matched by its folder. A command reads through `reading`
or writes through `writing` (`repository-work.ts`), which refuses with git's reason and has a write announced. The
system (`system.ts`) follows the folder that is shown, and does nothing but turn what may be a change into one
announcement.

**What is done to files is a command too, and names each by its whole path** (`code/be/commands/files.ts`), so none of them
asks which folder is open. A window waits for each file it shows to change: `waitForChange` is told which version of the
file the window has, and answers once another is there (`code/be/open-files.ts`). The wait ends with its window, and is
made again with each version read.

**A file event is a hint, and whoever owns the truth says whether anything changed.** The watchers of source
control and of the open files are the worked example. The repository watcher (the engine's [`watcher.ts`](https://github.com/spankyed/apack-git/blob/master/src/watcher.ts)) reports only that a
checkout *may* have changed, and where; git is then asked, and `repository.CHANGED` goes out only when a part of the
repository differs from what the last check saw, naming the parts that do — its status, its files' diffs, its
history, stashes or worktrees (`GitRepository.refreshSnapshot`) — so a window asks again for those alone, and reads
again only the diffs it has open of the files the news names. An open file is looked at again, and is another one only
if it was written since, or is another length. So an event for nothing announces nothing, and neither watcher needs to be
exact.

- **An event the platform never delivered is made up for by reading again**, when something says a change is
  likely: `CHECK_FOR_EXTERNAL_CHANGES`, sent when a window gains focus, a terminal command finishes, an agent's
  turn ends, and a program in a terminal says it has stopped working (its OSC 7501 status leaves `working`). A
  new source of change sends that event; it does not add a watch.
- **A check compares with the last check, not the last read.** One window's own ask can read a change first, and
  the check is what tells the others.
- **The watcher names the files it saw change, and only those are read.** A report carries the working-tree paths
  that changed (`ChangedPaths`), the repository notes them (`noteChanged`), and the next read asks git about those
  paths alone and puts its answer into the snapshot it holds (`loadNoted`): a tenth of a whole status over
  100,000 files. That is the truth only while each file's standing is its own, so everything is read when it may
  not be: the index, HEAD or a ref moved; a rename, or a file added without its content, is in play;
  `.gitignore`, `.gitattributes` or `.gitmodules` changed; more files changed than are worth naming. A reconcile
  and a write made here have no event to go by, and read everything. The engine's [`noted-paths.spec.ts`](https://github.com/spankyed/apack-git/blob/master/tests/noted-paths.spec.ts) holds every case to
  what a whole status says, and says which of the two was asked of git.
- **Git is not asked while nobody is looking.** Every window showing the repository asks for its status when
  told it changed, so when none asks after an announcement, none is showing it: a hint that arrives then is
  put off, and checked when a window next asks or gains focus (`unasked` and `owed`, `sourceControl/be/system.ts`). An agent editing
  files with the code surface closed runs no status per file event. A window shows the repository while the
  code surface is its active one (`commit.SHOWN`, `commit.HIDDEN`): every surface's machine runs from the
  window's start, so a window showing another surface keeps what it was told changed and asks when it is
  shown, and asks nothing before.
- **One status may write git's index, at a moment chosen for it.** Every read runs with `GIT_OPTIONAL_LOCKS=0`,
  so git never keeps what it learns of the files: after a checkout or a formatter over the tree, each status
  reads every file again (about 1.75 s against 95 ms over 50,000 files, 2026-11-11, a busy machine). The check
  that follows a terminal command or an agent's turn ending lets git write it (`refreshSnapshot`'s
  `refreshIndex`), and only when a change too wide to name, or to git's own state, has been noted since the
  last time. Writing holds git's lock for as long as that status takes, in which a git run from a terminal is
  refused: never on a window's focus or ask, which may be the user on their way to that terminal, and not
  while a write made here is running or waiting, behind which the status and every read after it would wait.
- **A file as a commit has it is read through one git kept open** (the engine's [`objects.ts`](https://github.com/spankyed/apack-git/blob/master/src/objects.ts), `cat-file --batch`): a
  pull request's view reads two versions of every file it lists. Never the staged version, which that git
  would go on answering from the index as it first read it. It answers in the order it was asked, so it is
  watched while it owes an answer and ended when it does no work, as a git run for one read is.
- **One piece of a file's change is staged by a patch git made** (the engine's [`hunks.ts`](https://github.com/spankyed/apack-git/blob/master/src/hunks.ts)): the diff a window is sent
  carries the file's hunks, each with an id, and staging one is `git apply --cached` of the patch that applies
  it alone, `--reverse` to take it back out of what is staged. Git cut the patch and git reads it back, so line
  endings and filters are git's on both sides. Four things keep that true. The patch is bytes and never
  leaves the backend as text, since a file need not be UTF-8. It is cut with the format `git apply` reads,
  whatever the user told `git diff`. Alone, it is numbered for the index it is applied to, where the whole
  diff numbers it past the pieces above it. And its id is where it is on the side that stays put with what it
  holds, so a piece still on screen after another was staged is the piece git cuts now, and one whose file
  changed is refused. Only a plainly modified file has pieces: one that is new, deleted, renamed or binary is
  staged whole.
- **A folder git tracks nothing in is one row**, as git lists it unless the user told it to list every file
  (`status.showUntrackedFiles`): a folder of thousands of files nobody ignored is one line, and is not walked
  (30,000 files: 0.01 s and 65 bytes against 0.13 s and 916 KB, 2026-11-11). Its path ends with `/`, and the
  window lists what is in it when the row is opened (`readUntracked`). Asked about a file inside such a
  folder git answers with the file, where a whole status has the folder, so the path-scoped read asks about the
  folder: the one held as a row, or for an untracked path it did not hold, that path's own folder, falling back
  to the whole status only when that folder too is one git tracks nothing in. Staging the row stages the
  folder, and discarding it removes what git lists there and leaves what it ignores. A row's path reaches git
  as that path from the top of the checkout, letter for letter (`rowSpec`): `app/[id]/` as a pattern is
  `app/i/` too. A folder that is a repository of its own lists nothing and is not removed, which is said.
  A folder row reads as changed whenever it is read, by a read of everything too, and a window reads again
  the diffs it has open under a folder the news names.
- **A repository cannot make git run a program before the user trusts it.** A repository's own configuration
  and hooks can name programs, and a plain status runs one: opening a folder was enough. The engine reads what
  a repository would run without running it (its [`trust.ts`](https://github.com/spankyed/apack-git/blob/master/src/trust.ts)) and, while that names anything, refuses every
  command there with `untrusted` and the list. The panel shows the list in place of the status and offers to
  trust the repository (`trustRepository`), which is remembered as a row (`TrustedRepository`) by where the
  repository's git state really lives, so its linked worktrees share it. The page of source control's settings
  lists them, and one that is removed there is asked about again.
  What is trusted is the repository git names for the folder, and only where a window says it showed the user that
  one. A repository that names nothing is read as before, trusted or not. This is about the git the engine runs: a terminal and an
  agent run in the folder too, and are not gated by it.
- **A discard keeps what it removes, and the panel offers it back.** Before a changed file is checked out
  again, or an untracked file or folder deleted, the engine writes what is about to go into git's object store
  as a tree built with an index of its own (its [`discards.ts`](https://github.com/spankyed/apack-git/blob/master/src/discards.ts)), and the answer to the discard carries its id:
  the panel offers Undo (`restoreDiscarded`), which leaves alone and names what has changed or been
  made again since. The user's index, refs and stash are not touched. A file over 10 MB is removed without a
  copy, which the confirmation says before the discard (`previewDiscard`). Nothing refers to the tree,
  so git keeps it for about two weeks, which the panel says; when the copy cannot be taken, nothing is removed.
- **A push, a pull and a checkout say how far along they are** to the window that asked, as the progress of its ask:
  git is run with `--progress` and its error stream read as it arrives (the engine's [`progress.ts`](https://github.com/spankyed/apack-git/blob/master/src/progress.ts)), and what it says of
  a failure is taken with the progress left out.
- **What a branch was made from is read where it was written down, and guessed otherwise** (`getPRBaseBranch`):
  `branch.<name>.apack-base`, which this app writes when it makes a branch; VS Code's `vscode-merge-base`; git's
  own record of the branch's first move, which names a branch only when it was made from one by name; then the
  nearest branch by commits. One that names a branch that is gone is passed over.
- **Every git command can be logged with how long it took** (source control's setting `logGitCommands`, the
  `git-commands` log source): off by default, since a status runs for most file events.
- **A watch that fails is said to the user.** the status a window is answered with carries `watching`, and the panel says live
  updates are off; the next check opens the watch again.
- **A tree is watched with Node's own `fs.watch`, and no native watcher library is loaded** (the engine's [`directory-watch.ts`](https://github.com/spankyed/apack-git/blob/master/src/directory-watch.ts)).
  macOS and Windows watch a tree natively, and Node's recursive watch is that watch. Linux has no watch over a
  tree, and Node's recursive watch there holds one per file and reads the whole tree before it returns, so a
  watch is held on each directory that is not ignored (`perDirectorySubscriber`): a directory is watched and then
  read, one that appears is watched the same way and reported again once its watches are in place, and one that
  goes has its watches closed with it. `@parcel/watcher` was measured on all three platforms and is used on none:
  heap corruption on macOS and Windows, and on Linux a close it refuses and inotify watches it leaves behind
  ([what was measured](../../docs/issues/ISSUE-dev-loop-file-watching.md#code-map)). A watcher that needs a
  native binding earns its place by surviving its directory being deleted as its watch closes, and holding no
  watch afterwards.

**Why a git command failed is read in one place, and travels as a code.** Git says why in prose, in English
because every git child is run in English, and `classifyGitError` (the engine's [`errors.ts`](https://github.com/spankyed/apack-git/blob/master/src/errors.ts)) turns what
it printed on either stream into a `GitErrorCode`, by the lines git itself writes, each from its start: a
phrase found anywhere would be read out of a branch's name, a hook's output or another step's line. A caller that needs to know why reads `result.code`, never the
text; a failure thrown to a handler is a `GitError` carrying it, and the ask fails as `git` with it, which the
panel reads. A new reason is a new entry in that module's list, most telling first, with a case in
the engine's [`failures.spec.ts`](https://github.com/spankyed/apack-git/blob/master/tests/failures.spec.ts) that fails a real git that way.

- **A remote that asks for a sign-in is refused at once**, since git runs with its prompts off, so the refusal
  comes with what can be done about it (`SignInHelp`, `sourceControl/be/sign-in-help.ts`), read from the remote's address: for GitHub
  over HTTPS the panel offers to sign in to GitHub, and for a key or another host it says which sign-in is
  missing. A push or a pull refused that way is run again once the sign-in is set up.
- **Git signs in to GitHub with the app's own sign-in, given on each command and never written to a config**
  (`withGitHubSignIn`, `app-git-repository.ts`): a credential helper named through `GIT_CONFIG_COUNT`, answering
  from a variable only that git run sees, and asked after the user's own helpers, so a user whose git already signs
  in keeps that. Git hands a sign-in that worked to every helper to keep, so signing out has git forget the token
  too (`git credential reject`, `pullRequests/be/sign-in.ts`).
- **What is asked of GitHub is a command too, and names the checkout it is for** (`pullRequests/be/commands.ts`). It
  calls GitHub's API with that sign-in (`github-api.ts`, through `gitHubOf` in `on-github.ts`): GraphQL for reads, in
  the shapes the panel takes, and REST for most writes. A refusal comes back as the reason the
  panel acts on (`GitHubApiFailure`), never as GitHub's prose to match.

**A surface asks through its machine, which matches the answer to the ask.** A `loads` entry asks from the data it
names (`from`) and a `calls` entry by its key, so an answer to an ask since replaced or cancelled is never handled, and
no surface compares an answer with what it asked. The brain's node details are the worked example: `details` loads from
`detailsRequest`, so whatever wants a node's details sets that, and selecting another node cancels the ask for the last
(`tests/features/brain/fe/run-node-correlation.spec.ts`). A row a window shows needs no ask at all: it is a view.

**What is kept from an answer is kept under what was asked.** A PR's diff goes in `diffsByRef` under
`refKey(base, head)`, and its answer must **not** write `prBaseBranch`, half the key the view reads under
(`tests/features/code/fe/features/pull-request/pr-correlation.spec.ts`).

**And a clock orders answers; it doesn't match them.** Two answers can hold the same PR's details, so each says when it
was read from GitHub (`fetchedAt`) and the view keeps the newest. It is a time and not a counter because the window
outlives the backend: a counter starts again when the backend does, and every later answer would read as older.

## Agents

Claude Code and Codex answer in threads (`features/agents`). The chat's window calls the command `send`, which writes the
message and a `Turn` and starts the agent: no flow is on that way, and a flow hears of a turn afterwards (`flow-events.ts`).

- **An agent is a provider** (`be/provider.ts`, `AgentProvider`), a folder under `be/providers/` and a line in its
  `index.ts`. It holds what is its program's own: how that is started, spoken to and read, its settings (`settings.ts`, which the
  session panel is drawn from), its commands and its sessions. Nothing else names one: a window lists them by the view `agents`.
- **What is the same for every agent is the turn runner's** (`be/turn.ts`): one turn of a thread at a time
  (`turn-slots.ts`), what waits its turn, the folder, the rows of the reply (`reply.ts`), what is asked of the user
  (`requests.ts`), how a turn ends and what comes after. A provider tells it what happens through the `TurnSink`.
- **Whether a thread is busy is its last turn's `state`**, and nothing else keeps it. What was going on when the app ended is
  settled as it starts again (`settleTurns`, `features/hooks.ts`), and what waits for the user goes on waiting.
- **What an agent asks is a message with a `request` block**, and is on the turn's `requests` while it is open. The
  view `waiting` lists those of every thread.
- **What is asked without a thread** (a commit message, a query in words) is the command `ask`, or `askOnce` (`be/one-off.ts`) for code of this pack: the agent of short
  answers takes it, in no session, and the asker gets its text.
- `tests/features/agents/be/providers.spec.ts` is what every agent has to pass, over a stand-in for its program
  (`tests/_support/fake-agents/`). No test starts a real one: `programOf` refuses it.

## Services

A service is an object of functions that the user's scripts call as `services.<key>`, next to the host's (`@apackdev/sdk/services`). A feature lists its own under `services` in its `feature.ts`, from modules in its `be/services/`:

`chat`, `artifact`, `cli`, `github`, `pages`, `action`, `prompt`, and `repository`, which hands scripts the features' repositories by name (`src/replaced/repositories.ts`)

Code of the pack imports the module instead, as it does any other. The shipped actions and flow steps are written as the user's scripts are, and are checked against `Services` of `src/replaced/services.ts`:

- List only what scripts call through `services.<key>`. Everything else stays a plain export
- Don't re-export `query`/`create`/`write` or other SDK modules. Actions can import nothing but `@apackdev/sdk/actions`, so they read and write entities through `services.repository`
- No third-party types in the contract. Give the export an explicit type when inference would name one, so they stay inside the service module and raw handles surface as `unknown` or an opaque branded type

Model calls go through the host's `services.inference` (AI SDK 7, `provider:model` ids): the `llm` step calls it with the node's `model`, and the pack has no model code or `ai` dependency of its own.

## EARS (Entity types + Relations)

Each feature declares its entity types, relation kinds and roles in its `entities.ts`, and `#generated/ears.ts` types the engine with them all and with the SDK's own: the flow model (Flow, Node, Action, Prompt; contains, transitions_to, instance_of). The SDK defines their shapes (import `ActionEntity`, `PromptEntity`, `FlowEntity`, `NodeBase` from `@apackdev/sdk`) and owns their repositories (`flowRepository`, `actionRepository`, `promptRepository` from `@apackdev/sdk/repositories`): the flows, actions and prompts repositories here (`flowsQueries`/`flowsCommands`, `actionQueries`/`actionCommands`, `promptQueries`/`promptCommands`) expose their methods by reference (`byId: actionRepository.byId`, never a wrapper re-declaring the signature), so this pack's code reaches all its data through its features' repositories, and add the surfaces' views (a flow's `extendedData`, paging, a flow created with its entry node). The root flow is only the flow with the root role: the flows `list` view carries it beside the flows, a write changes it on `SET_ROOT_FLOW`, and the brain sends the root flow it started with (`BRAIN_STARTED`'s `rootFlowId`), which the Flows and Brain settings compare to offer a restart. No setting records either. Exporting actions and prompts to write files isn't a view: `export-actions.ts` and `export-prompts.ts` beside the repositories read through them. Settings is neither's: the host declares and owns its persisted row beside `AppState` (`HOST_ENTITY_TYPES`). A page's links are derived from its text by a projection (`features/pages/projections.ts`): `links`, the ids of the pages it names, which the value index answers "who links here?" from.
The effective document has three owners: `app`, `packs[packId][groupId]`, and
`features[featureRef]`. The common catalog supplies definitions even for disabled installed packs;
the host writer composes defaults and explicit overrides and validates each effective value.
Reset removes an override; an explicit value equal to a default remains a choice until reset.
The pack uses owner-bound handles from `#generated/settings.ts`; app-wide replacement and backup
coordination belong to host services. A form's save answers whether it was taken or refused, and once one was
taken the host tells the feature it belongs to what changed. Onboarding completion is lifecycle
state accessed through `services.onboarding.isComplete()`/`complete()`, not a preference. Which tabs show and the surface last open are the host's, in `AppState`. A flow run is not an entity: the brain records it in `services.runHistory`. API keys aren't entities: Settings → Providers asks the host's `host/secrets` to change them, packs reach them through `services.secrets`, and the sign-in to GitHub is this pack's own secret (`services.secrets.own`, `features/pullRequests/be/sign-in.ts`). Where a program of the user's machine is, `findProgram` answers (`features/code/be/utils/find-program.ts`): the path set for it, in the agents' settings for an agent, or where its installers put it.

An entity type, a relation kind and a role are written as the text they are (`'Thread'`, `'has_block'`), which the typed operations check. An id is `IdOf<'Thread'>`, or `IdOf` for one of any type (`@apackdev/sdk/define`), and a row's type is what `entities.ts` exports under the entity's name.

The doors in `src/__generated__/`:
- `ears.ts` — the typed `query`/`create`/`upsert`/`write`/`transact`/`newId`/`getAttr` and the rest of the engine's operations, `PackShapes` (entity type → row; a numbered entity's row has the `shortCode` the engine writes, `` `THR-${number}` `` for a thread) and `EntityName`. Feature code imports its writes from here; migrations write with the unchecked `untypedCreate`/`untypedUpsert`/`untypedWrite` from `@apackdev/sdk/ears`
- `events.ts` — the typed sends: a system takes what its contract's `incoming` says, and a surface what its own system sends (`outgoing`) and the `inbox` its `Contract` declares — the flows surface takes the three action events it handles. Frontend state machines and systems send to systems with `tell` (to the brain's role with `{ role: 'brain' }`); backend code sends to surfaces with `broadcast`, which reaches every window, and frontend code with `sendToSurface`, which reaches this window's actor. Don't import these from `@apackdev/sdk/events`; a surface that takes events from anywhere but its own system declares them in its `Contract`'s `inbox` (`fe/contract.ts`). Subscriptions (`onConnected`, `onConnectionEnded`) come from `@apackdev/sdk/events`, `onLog` from `@apackdev/sdk/logger`. What a feature is asked, its command of that name answers, and else its system's `answers` handler; `ask(feature, name, args)`, from the same module, asks a feature of this pack and resolves to its `Outcome`, and `@apackdev/state` machines declare asks under `calls` or `loads`
- `settings.ts`, `state.ts` and `fe.ts` — see the package structure above

Logging and actions:
- Log with `createLogger(source)` from `@apackdev/sdk/logger`. The brain and step runtimes use `createLogger('brain', { debug: true })`, whose debug messages follow the brain surface's inspect switch (`setDebugEnabled('brain', …)`). Errors go through `reportError`, with `step` context in step runtimes. Backend code has no `console.*` (the pack rule `backend-console`)
- Action code runs through `runActionCode` (`extensions/steps/action/sandbox.ts`), for the action step and `services.action` alike: `params`, `services` (its `logger` named `action:<label>`, and its `emitter` saying the same of what it sends, `default-setup (action:<label>)` in `Message.by`), `z` and `flowId`. The action names every feature `<packId>/<featureId>` all the same — the stamp says who sent a message, and changes nothing about what a name means

## Content

Content sources compiled to JSON by `apack pack build`, as `content` in `pack.ts` describes them. Located in `src/content/`:

- `actions/`, `prompts/`, `flows/` — compiled by the SDK's own compilers (`pack.ts` names their folders and `onUserEdit: "offer"`, the only three entries that declare it: these are the pack's, customised, so a user who has edited one still gets its fixes offered. Every other entry is `theirs`)
- `pages/` — the pages it ships, a markdown file with front matter each (`documents` in `pack.ts`). The build copies the folder as it is, and the Pages feature reads it when the app starts and when a pack changes (`features/pages/pack-pages.ts`): a page the user hasn't touched becomes what the pack has, one they changed or deleted stays so. A slash command of the user's own is a page of type `command`; those of an agent are code (`features/agents/be/slash-commands.ts` and its provider's `commands.ts`)
- `src/extensions/help/` — Markdown articles in the folder `pack.ts` names as `help`, bundled into the runtime and displayed by the host Help feature
`tests/content` compares written entities against recorded goldens; [its CLAUDE.md](tests/content/CLAUDE.md) says what belongs in a golden, what must not, and when to re-record one. Its `default-setup.json` follows the pack's own sources; the v1/v2 scenario goldens follow fixture sources, so only a change in writing moves those. An action inlines its `_helpers/` at compile time, which makes one thing surprising and worth knowing whether or not a test notices: **editing one helper re-hashes every action that imports it**, and each new hash rewrites that row for every user who hasn't edited it. The goldens leave those hashes out, so a cosmetic edit doesn't move them; `tests/content/compiled-bodies.spec.ts` covers that every action and prompt compiled to a body that parses.

What each kind of content is written with comes from `pack.ts` too: the SDK's format applier for actions and prompts, and its flow applier. The host's apply (`applyPacks`, `@apackdev/host/packs/runtime`) hashes the compiled content files under `dist/runtime/content`, records that hash as the pack's `AppliedContent.revision` beside a hash per part of every item it wrote, and skips the pack when the revision still matches. `src/content/CLAUDE.md` covers this pack's entries, and `packages/apack-sdk/CLAUDE.md` ("Content engine") the merge.

See `src/content/CLAUDE.md` for authoring details.

## Tests

The Vitest config has two projects. Ordinary specs use the backend harness and stub Vue files.
`*.frontend.spec.ts` specs compile real Vue components in jsdom, with no backend setup; bind their
frontend ports explicitly using `startFeTestRuntime`. Both projects resolve published packages, and
both retain the small-test bounds. Keep component tests here with their owning pack source.

A spec's path under `tests/` mirrors the source it covers: `src/features/brain/be/trigger-dedupe.ts` is
covered by `tests/features/brain/be/trigger-dedupe.spec.ts`. No directory names a level, a cost half or a
history — which half a spec runs in is its `.integration.spec.ts` suffix, decided by measured cost — and
support directories take a `_` prefix. `internal-repo-checks/tests/spec-placement.tree.spec.ts` fails a directory here
that names no directory under `src/`. The reference is
[`docs/references/test-inventory.md`](../../docs/references/test-inventory.md).

## Flow steps

Step definitions in `src/extensions/steps/`. Each step directory contains:

- `step.ts` — the step, `defineStep({ … })`: its labels and defaults (`node`), what compiles and runs it (`build`, `runtime`, or `trigger`), and how the flow editor draws it (`fe`), whose component and layout are paths
- `build.ts` — the `compile`, `validate`, `getLabel` and `decompile` functions (a trigger's `compile` and `decompile`, for schedule and listener), and no FE or runtime imports
- `types.ts` — step-specific types
- `form.vue` — optional editor form component
- `runtime.ts` — optional runtime handler (action, create, fire, llm, query, schedule, switch, transform, update)

A new step is one directory and one line in `steps.ts`, keyed by its type, which the flows feature lists as its `steps`. A step's
`fe` is data and paths, so nothing of it is imported by the backend. The shipped flows are written with the functions of
`flow-helpers.ts` beside it, one per step they use.

13 steps: **action**, **llm**, **switch**, **fire**, **transform**, **query**, **subflow**, **create**, **update**, **keep_alive** (in `keep-alive/`), **kill**, **schedule** (trigger), **listener** (trigger).

## Artifacts

Listed in `src/extensions/artifacts/artifacts.ts`, keyed by type: each entry names a `lucide-vue-next` icon and the
viewer that opens it. 5 types, each with a viewer component in `src/extensions/artifacts/viewers/`:

text, markdown, diff, plan, page

`text` is the one an artifact of a type no pack declares is shown in.

`SessionPanel.vue` lies beside them and is no viewer: the threads' canvas shows it beside what was made in a thread. It shows
the thread's session with its agent, and changes its settings and its goal, from the views and commands of
`features/agents`. Its parts are in `session/`, and it names no agent.

Both are the window's: the backend is told each type and nothing else.

**An interactive viewer is self-contained, and does it in three moves.** Most viewers only render, but one that
the user can act on — `diff-artifact.vue` — holds
its own state and logic over generic mechanisms, so **no feature carries artifact-specific code**. That is the
whole point of an artifact: a new type is a definition and a component, never a case in somebody's system.

- **Derive the backend's answer from `props.artifact`; mirror only what the user edits.** What was decided is a
  `computed` over `props.artifact.content`, so the row is the single source of it — a `ref` written once from the
  prop shows the user an approval the backend never recorded. What the user types or ticks does need local state,
  and then it needs a `watch` on the prop to resync, or it goes stale the first time anything else writes that row.
  The test is who owns the value: the backend's is read, the user's in-progress edit is held.
- **Read another surface's state with `useSurfaceState`** (`#generated/fe`), which is a value and not an actor, so
  it follows that surface arriving and reloading.
- **Ask the feature it concerns to do what the user decided** — `ask('agents', 'takeBack', { artifactId, … })`, with
  what it refuses said in the viewer. What is decided travels without the surface showing it knowing of it.

**A viewer addresses a surface by its ref, and that is the whole of its reach.** It is rendered by the host outside
any single feature component tree — the same viewer can be shown by several surfaces — so feature-scoped `useState('<feature>')`
has no single owning surface for it. `useSurfaceState` reads by ref and `sendToSurface` sends by ref. A surface answers
nothing: what has an answer is asked of a feature (`ask`, `#generated/events`).

## Message blocks

Listed in `src/extensions/blocks/blocks.ts`, keyed by type: each entry names the component that draws it and,
where there is one, its backend part, so adding a block is a component and a line. Two kinds:

**Display blocks** (default): prompt, note, markdown, tool-activity, thinking, tool-input, context-usage, session-list

**Input blocks** (`kind: 'input'`): toggles, file-picker, choice, text, approval, question, project-select, request

The components live under `src/extensions/blocks/{display,input}/`, but `kind` is the entry's and not the folder's:
`toggles` is an input block sitting in `display/`.
`input/parts/` and `input/request/` hold no blocks: they are what several of the input blocks, and the one with an agent's
request, are made of.

The chat gives an input block its `props` as they were sent. Beside them it gives `disabled` (it has been answered),
`response` (the answer) and `blockId`, by which a block keeps what a person has chosen or written and not sent yet
(`input/parts/block-draft.ts`): it is still there when they come back from another page.

A message in the chat is as wide as what is in it, and a field of text asks for no more than twenty letters. So a block
with a field says how wide it is (`w-[480px] max-w-full`), and so does one that draws a bar or a table.

## Extensions

- **Text editor extensions** (`textEditor` in `pack.ts`) — reference suggestions and command viewer decoration. The stored reference node belongs to the native UI pack; default-setup contributes providers and popups. The slash-command popup is **not** one of these: it is built into the editor (`@apackdev/ui`'s `components/tiptap/extensions/command-suggestion.ts`), which whoever holds one gives its commands
- **Help articles** (`src/extensions/help/`) — Markdown shown in Settings → Help (`help` in `pack.ts`).
- **App extensions** — Welcome screen component (`src/extensions/app/Welcome.vue`, `appExtensions` in `pack.ts`). The root of `src/extensions/` holds kind-folders only (`app/`, `artifacts/`, `blocks/`, `help/`, `steps/`, `tiptap/`), never a component: a loose file there reads as a kind that isn't one.
- **References** — the threads and pages features each say in their `feature.ts` (`references`), for the tiptap reference system: which of each feature's things can be linked to from an editor, and how to render and open a link.

## Migrations

This pack declares no migrations. Historical conversion for pre-0.4 settings has been removed. Future
supported data changes may declare versioned migrations in `pack.ts` (`migrations`); see
`packages/apack-host/src/migrations/CLAUDE.md`. Normal boot and imports use the current contract.

## Boot sequence extensions

`pack.ts` names two hooks, both in `src/features/hooks.ts`:
- `onInit` — folds the text of messages a turn left unfinished when the process ended under it
- `onShutdown` — marks unfinished runs `stopped` and ends the agent child processes. Terminals are left alone: the broker holds them, outside this process

## Build

- `apack pack build` bundles the types a code editor completes against, one text per `dsl` entry of `pack.ts`, and writes them into the pack's snapshot (`dslDefinitions`), where the app reads them
- `npm run build:default-setup` from the repo root runs this package's `npm run build`
- `npm run build:dev` runs `apack pack build --dev`, which leaves out the pack rules, and the frontend bundle, since the app's dev server compiles this pack's frontend from source
- **The pack names its own modules one way: `#` subpath imports.** `#generated/*`, `#features/*`,
  `#extensions/*`, declared in `package.json` `imports` — a Node standard that Node,
  Vite and esbuild all resolve with no configuration, and private to this package by construction. It replaced
  a `@/…` TypeScript `paths` mapping that no runtime reads, which four separate bundler configs each had to
  re-implement; the pack rule `pack-own-aliases` refuses a `@/` specifier.
  **The mapping is declared twice, and has to be.** `package.json` `imports` is what the runtimes read, and
  `tsconfig.json` `paths` mirrors it because `tsc` under `moduleResolution: bundler` will not resolve a `#`
  specifier from `package.json` alone — spiked 2026-09-26, and `apack pack init`'s scaffold carries the same pair
  with the same comment. Changing `moduleResolution` invalidates that, so don't.
- **A specifier names the file that is there, extension and all** — `#generated/events.ts`, `./contract.ts`,
  `./repository/index.ts`, `./canvas.vue` — for a `#` import and a relative one alike. Not nothing, which
  no runtime resolves in ESM; not `.js`, which names a file a pack never emits, since a pack ships one bundle rather than a
  module per source. The pack rule `own-modules` refuses both, and
  `npm run lint:fix` repairs them. This is what `allowImportingTsExtensions` in `tsconfig.json`
  is for; nothing looks for a missing suffix.
- `npm run typecheck` runs `vue-tsc` over the `.ts`, `.vue` and `src/defs/` files
- Vitest config at `vitest.config.ts`. The pack has one tsconfig, whose `include` covers the tests, so `npm run typecheck` checks them with the source. Unit tests run on `@apackdev/testing/harness` (`tests/setup.ts`: `setupPackTests({ pack })`, the pack being what `pack.ts` exports), in memory, with no `@apackdev/host` or API imports (the pack rule `host-imports` and the lint rule `apack/imports` refuse them). Systems run with `startApp`, flows with `importFlows` (a root flow, `root: true`, or default-setup's own through `tests/_support/flows.ts`) and `runFlow`, as the app runs them, and the host's services and those the scripts take by name are mocked with `mockService` (`inference` with `mockInference`). A service of the pack that its own code imports is replaced in its module, with `vi.spyOn`. The registered packs are the harness's registry for the test file: a test that needs another pack registers one with the harness's `registerPack`/`unregisterPack`, and frontend layout tests supply explicit declaration entries and accepted callback bindings through `startFeTestRuntime` (`features/flows/fe/canvas/layout-utils.spec.ts`)
- Installation does not run pack codegen: npm can run a workspace `prepare` hook before the CLI is linked, even with `--ignore-scripts`. For direct codegen, run `npm run packages:ensure` followed by `npm run generate:entries -w @app/default-setup` after installing dependencies. The root typecheck and `npm run build:default-setup` already build the public packages and generate entries before reading them.
- `npm run build` is `apack pack build`, the same command every pack is built by: `dist` whole, or as it was (`packages/apack-cli/CLAUDE.md`, "A build"). `apack pack build --watch` makes a development build after each change to what the build reads and hands the app one that moved the backend, which is the edit loop `npm run dev` runs
