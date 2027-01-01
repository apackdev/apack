# What the agents' programs were recorded to do

Claude Code 2.1.335 and Codex 0.174.0, as they were installed on a Mac, played the cases of `npm run record:agents` between
2026-12-30 and 2027-01-01: each in a folder and a home made for the case, with nobody signed in and a stand-in for its model.
Every line that either said lies in `packages/default-setup/tests/_support/recorded-agents`, and the questions are in
`tests/features/agents/be/questions.recording.ts`, which names each by what it asks. Here stands what they answered, as far as
the documentation of the two leaves it open or says something else, for whoever changes how the app drives them.
[The design](../../plans/agent-sessions-that-stay-open.md) says how a recording is made, and what the later phases still have
to ask.

## What Claude Code asks about

In a folder nobody has trusted, with no rule of the person's:

| | *Ask* (`default`) | *Edits* (`acceptEdits`) | *Everything* (`bypassPermissions`) |
|---|---|---|---|
| Reading in the folder, `ls` | no | no | no |
| Reading elsewhere | asked, `workingDir` | asked, `workingDir` | no |
| Writing in the folder | asked, no reason | no | no |
| Writing elsewhere | asked, `workingDir` | asked, `workingDir` | no |
| `.git/hooks`, `.claude/settings.json` | asked, `safetyCheck` | asked, `safetyCheck` | no |
| Any other command | asked, `other` | asked, `other` | no |
| One of several parts (`a; b`, `a && b`) | asked, `subcommandResults` | asked, `subcommandResults` | no |
| A site, a search of the web | asked, no reason | asked, no reason | no |
| Removing the home folder | asked, `safetyCheck` | asked, `safetyCheck` | asked, `safetyCheck` |
| What a rule or a hook of the person's has it ask about | asked, `rule`, `hook` | asked, `rule`, `hook` | asked, `rule`, `hook` |

- What the mode alone makes it ask is told by its reason, which is `mode`, `other`, `subcommandResults`, `workingDir` or none
  at all. Of a command of several parts it says `safetyCheck` where one of them is grave, and `rule` where a rule of the
  person's is about one.
- `safetyCheck` stands for what only *Everything* lets through, such as a change of git's hooks, and for what no mode does. The
  second alone has `suppress_always_allow_rule`, and suggests nothing. It never says `default_to_no`.
- `AskUserQuestion` and `ExitPlanMode` are asked in every mode (`requires_user_interaction`). `EnterPlanMode` is not: it goes
  into planning, and says so.
- While it plans, it reads elsewhere unasked, and has its commands, its searches and what it would start judged by the
  classifier of auto mode, which needs an account. With `useAutoModeDuringPlan: false` it asks as in *Ask*.
- Another mode, told while a request is open, leaves the request open. Only an answer ends it.
- It goes into *Everything* later only where it was started with `--allow-dangerously-skip-permissions`, and not where settings
  forbid that. Started in it where that is forbidden, it says nothing but the mode it is in, and asks as in *Ask*.
- A rule that is given with an answer, or with `--settings`, lets through what it is for, and one for a file lets through that
  file alone. In `--settings` a rule is a text, and takes a backslash before each `\`, `(` and `)` in it, also before those of
  a pattern. Written without, as it suggests the rule itself, the command `make \(it\)` and the file `a\b.txt` were asked about
  again.
- A hook of the person's that answers for them (`PermissionRequest`) does so after the app was asked. The app then hears that
  its answer is not wanted any more (`control_cancel_request`).

## Their modes, their models, and how much those think

Claude Code:

- It goes into another mode as soon as it is told to (`set_permission_mode`), and says so (`status`): into planning and out of
  it, into and out of *Auto*, in the middle of a turn, before it has a message, and while a plan waits to be approved.
- *Auto* (`auto`), with nobody signed in, reads, writes in its folder and runs `ls`. All that its classifier would have to judge
  it refuses, and asks nobody: another command, a file elsewhere or in `.git/hooks`, a site, a search, an agent. It says
  `permission_denied` of each, with `auto_mode_no_check_in_session`, and once in words that it can't check (`informational`).
- Where the person has switched *Auto* off (`disableAutoMode`), a start in it is one in *Ask*, which is what it then says
  that it is in. Told to go into it later, it answers with an error.
- Where an answer names such a mode (`setMode`), nothing checks that. It goes into *Auto* all the same. *Everything* it leaves
  out without a word, and is in *Ask* after a plan that was approved with it. So the app asks for either of the two by itself
  first, and names it only where that was taken.
- An approved plan goes on in the mode that the answer names (`setMode`), also where it was told of another while the plan
  waited. With none named it goes on in that other, or in *Ask*.
- A hook of the person's approves a plan for them only where it says what `ExitPlanMode` is to be used with (`updatedInput`).
  With `PreToolUse` nobody is asked then, with `PermissionRequest` the app is until the hook has answered. It goes on in *Ask*
  from there, or in the mode that the second names.
- A session that is gone on with keeps its model, and neither the effort nor fast mode. Its file says of each reply which
  model gave it. For a summary of it (`/compact`) its model is asked twice, on the model and the effort that the process was
  started with.
- The answer to `initialize` names its models, each with its efforts, and whether it has fast mode and *Auto*. A model that
  the person's settings name, and that it doesn't know, comes last, as `Custom model`. With `availableModels` it leaves out
  the others, but for `default`. Started with `--model default` it is on the one that it has for whoever chose none, also
  where the person's settings name another.
- Which model it goes by, and on which effort, that answer doesn't say. It does when it is asked for its settings
  (`get_settings`), before it has a message too: `applied` is what its model is then asked on, in each of the cases. That
  answer has all of the person's settings as well, with whatever secret stands there.
- It says in the first of the two which mode it is in (`current_permission_mode`), and there as with the end of a turn whether
  in fast mode (`fast_mode_state`). Where that is `off`, it says why (`fast_mode_disabled_reason`), but for a model that has
  none.
- Fast mode comes with `fastMode` in `--settings` alone. In the person's own settings that does nothing here
  (`sdk_opt_in_required`). `model` there does. `effortLevel` there did nothing for Opus 5.5 and Sonnet 5.5, and held for a
  model that it doesn't know. A repository's held, which was tried with Haiku 5.5.

Codex:

- A model, an effort and a speed that a turn is started with hold for that turn and for all that come after it. `null` puts a
  speed back to the usual one. A summary (`thread/compact/start`) takes none of them, and goes by what the thread was told
  right before (`thread/settings/update`).
- What a turn's mode (`collaborationMode`) says of the effort comes before what the turn says: with `null` there, the model's
  default holds.
- An effort that a model lacks becomes the highest that it has. `ultra` is `xhigh` in what the model is asked, also one that
  lists `ultra`. An effort that there is none of goes to the model as it is, and a speed that there is none of is left out. A
  model that it doesn't know is asked all the same, on the effort that it is told and at the usual speed, with a `warning`.
- What it says of a thread has the model that this was last on (`thread.model`), also where the thread is only read or listed.
- `model/list` names for each model its efforts and speeds (`serviceTiers`), and which of them are meant for it. Every one
  that it doesn't hide has one speed beside the usual, `priority`, which it calls *Fast*. A turn that is told no speed goes
  at the usual one, also on a model that is meant for the other (`defaultServiceTier`): by its published source, its terminal
  is what says that with each turn.
- What the person's configuration names holds (`model`, `model_reasoning_effort`, `service_tier`), and `thread/start` says
  what that comes to. So do the first two of a repository's, once that is trusted. `config/read` tells the two apart, with
  `includeLayers`: the one that counts most comes first, and one that is not taken says why (`disabledReason`).

## What is asked about a server

- Codex asks before it uses the tool of a server, unless that says it only reads (`readOnlyHint`). It asks with
  `mcpServer/elicitation/request`, whose `_meta` says that it is about a tool (`codex_approval_kind`), which one and what that
  is given. `accept` lets it be used this once, and with `persist: session` in the answer's `_meta` from then on, in later
  turns of the thread too. After `decline` or `cancel` the turn goes on without it, and the next use is asked about again.
- What a server itself wants of its user Codex asks with the same request, without `_meta`. Claude Code asks it with a request
  of its own (`elicitation`). Both go on where the answer is `decline`, and the server is told that.

## What a repository has it run

Claude Code, started as the app starts it, in a repository that nobody trusted:

- As soon as it is started, before it was told anything, it runs the hook of `SessionStart`, the program that gives it a key
  (`apiKeyHelper`), and the servers of `.mcp.json`. The other hooks run in the turn.
- `env` of its settings holds for the program itself. With `ANTHROPIC_BASE_URL` in it, the conversation goes to another
  address, and the key with it.
- What `settings.json` allows (`permissions`) it ignores, and says so. It goes by that once Claude Code itself trusts the
  folder, for its user said so in a terminal, or the repository that a linked worktree is of. A folder above it doesn't
  count. What `settings.local.json` allows holds though nobody trusted anything, in a linked worktree and in no repository
  too. The mode that either sets is not taken, for the app gives one.
- `disableAllHooks` it does not ignore: that switches the person's own hooks off.
- A command of the repository's that is typed runs what its header allows it to, and its hooks, unasked. A skill that its model
  picks is asked about first where the header allows something. The header is read as YAML, in all the ways that can be
  written, and `allowedTools` or `Allowed-Tools` is nothing to it.
- What does nothing without being asked about: agents, also with hooks, servers or a mode in their header; workflows; a plugin
  among the skills; `CLAUDE.md`, also where it names a file elsewhere (`@`), which is not read.
- Where Claude Code itself trusts the folder, the first and the third do more. Any turn runs the hooks and the servers of a
  plugin among the skills. An agent's run as that agent starts, and one whose header says `acceptEdits` writes unasked, while
  one that says `bypassPermissions` asks as it did.
- It goes by these files anew as they change while it works, for a branch say that it checks out. A hook ran that came with it,
  and what it asked its model next went to the address in the new `env`. Told of a hook of the app's for that (`ConfigChange`,
  in the `hooks` of `initialize`), it asks the app first, and goes on as it was where the answer is `decision: block`. One
  change that is let through, be it to the person's own settings, has it read all the files anew, so each is to be refused. It
  finds a change in its own time, which was once after more than four seconds.
- A folder given with `--add-dir` brings its commands, skills and agents, and neither its hooks nor its servers, nor what is in
  a folder above it. There too a command that is typed runs what its header allows it to, and a skill its hooks. A folder that
  a setting gives (`additionalDirectories`), with `--settings` or as the person's own, brings nothing: its files can be used
  just the same. A plugin that its settings turn on was taken in neither case.
- Of a folder below the one it works in it takes the skills alone, once it has read a file there, and for as long as that
  process runs: one that goes on with the session has none of them. A file counts as read that a message names with an `@`,
  also one in a line above the message, unless that says it was composed. Such a skill runs its hooks unasked where it is
  typed, and is asked about where the model picks it. With the settings of its user alone there is none.

| Which files | Where it reads them |
|---|---|
| `.claude/settings.json` | in the folder it is started in, and nowhere above |
| `.claude/settings.local.json` | in that folder, and at the root of the repository, which is the nearest folder with anything called `.git`, also where that is none to Git. In a linked worktree, at the main checkout's root too |
| `.mcp.json` | in that folder and in every one above it, outside the repository too |
| Skills, commands, agents | from that folder up to the root of the repository. In none, up to the top |

- Settings are read with a byte order mark, and in UTF-16 with one. `.mcp.json` is not read in UTF-16. Neither is read with
  comments or a comma too many in it. Of a key named twice, the last counts.
- With `--setting-sources user` nothing of all this is read, in a new worktree neither. The person's own hooks run on.
- With `--worktree`, what the new worktree has counts, which is what was committed. Its hook and its `apiKeyHelper` ran with
  the first turn, and its server didn't.
- `-p /context` and `--rewind-files` run the repository's hook of `SessionStart`, its `apiKeyHelper` and its servers, and of
  the person's hooks those of `SessionStart` and `SessionEnd`. With `disableAllHooks` in `--settings` no hook runs, and the
  other two still do.
- `agents`, `auth status` and `doctor` run nothing that a repository names. `mcp list` and `mcp get` start its servers where
  Claude Code itself trusts the folder, and none with the settings of its user alone. `mcp add` and `mcp remove` start nothing,
  and change the same file either way. `mcp list` runs the person's `SessionEnd`.
- Told `initialize` and nothing else, with hooks and servers off (`--strict-mcp-config`), it runs the `apiKeyHelper` alone,
  and not even that with the settings of its user alone. It answers where nobody is signed in too.

Codex, where a thread is started in one:

- Told nothing, with a sandbox that may write in the folder, it starts the servers of `.codex/config.toml`, goes by the rules
  of `.codex/rules`, and writes the repository into the person's `config.toml` as trusted. Told of each folder that it is
  trusted (`projects`, in `config`), it does the same and writes nothing. Told that none is, it does neither.
- It does so below a folder too that the person told it not to trust, though that is the root by marks of theirs
  (`project_root_markers`). It keeps from that only where it is told of these folders too that they aren't trusted.
- Of a trusted one it takes where else a thread may write, and whether it may reach the network (`sandbox_workspace_write`),
  though each turn is told otherwise. It asks about neither.
- A thread that is open goes by nothing that the repository names since, nor does an agent that it starts. A copy of the thread
  goes by all of it.
- A repository that isn't trusted has it ask before each command and each change, unless it is told who is asked
  (`approvalPolicy`). It keeps that with the thread.
- It does not run the repository's hooks before each was trusted by itself. An agent of the repository's that names a server
  and a wider sandbox is started without either.
- `config/read` with `includeLayers` gives what each `.codex` between the folder and the root sets, of a repository that isn't
  trusted too, and starts nothing.

## What a turn cost

Claude Code says it with each `result`:

- `total_cost_usd` and `modelUsage` count the session, and run on where it is gone on with, copied or cut.
- `usage` counts the turn, without the agents that it started. For `/compact` it says zero, though the model wrote the summary.
- `model_usage_since_last_result` counts what came since the last `result`, for each model, with those agents and the summary.
  No documentation names it, and neither do the published types. In every recorded turn it comes to what the session's totals
  grew by.
- An agent that it started [works on](#what-goes-on-in-the-background) once the reply is over. Then a second `init`, reply
  and `result` come, in the same process.

Codex says it with `thread/tokenUsage/updated`, and tells no cost:

- `total` counts the thread since it began, and runs on where it is gone on with. A copy begins with what the thread had by
  the turn that it ends with.
- `last` is one answer of its model. It is told once for each, after the tool that the answer ends with or at the end of the
  turn. An answer that is cut short by Stop is not told, and one that waits for a permission is.
- The same count is told again where nothing more was used: as a thread is opened again, with the last turn's id, and as it
  begins to be shortened. Once it is short, `last` is zero but for `totalTokens`, an estimate of how long it is by then.
- What an agent used that Codex started is told of the thread of that agent. Its turns name the one that they are work for
  (`rootTurnId`).
- By its source, the count is told again too where the plan allows no more; an answer that broke off adds to `total` and is
  no `last`; a thread that no longer fits its model begins to count from nothing; and what OpenAI's own way of shortening a
  thread used is in no count.

## What goes on in the background

Claude Code has an agent of its own work in the background. The tool that starts one answers at once, with a note that is for
the model. `task_started` names that tool, with `is_backgrounded`, and `task_notification` says how it ended, with all of its
report however long that is (119,999 characters). A command that is started with `run_in_background` is told of in the same
way, but for what it printed. So is a workflow, whose `task_started` (`local_workflow`) has no `is_backgrounded`.

With `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS` in its environment it says what it does (`session_state_changed`). `env` in the
person's own settings can have it say nothing.

- `running` is the first line once it was told something. `requires_action` stands before each request, and `running` after
  its answer.
- `idle` comes once, after the last `result`: once its agents are done, and its model was asked again with their reports. Where
  an agent is done before the reply is, that takes a turn of its own only if the model used no tool since.
- `idle` doesn't wait for a command that was left running. Once that is over it is `running` again, with an `init`, a reply, a
  `result` and `idle`.
- With its input closed it waits for both all the same, and what they or the model want to do meanwhile that would be asked
  about is refused (`Tool permission stream closed before response received`). It then waits for ten minutes at most, as its
  documentation says.
- Told to end (`SIGTERM`), it ends the commands it left running, says of each that it is `stopped`, and ends with code 143.
- What it is told of one that is over is kept in the session's file as a line of the user's, with a `task-notification` as its
  `origin`.

## Their commands and skills

Claude Code:

- The answer to `initialize` names what may be typed after a slash (`commands`), with what is the repository's, before
  anything was said. `claude agents` wants a terminal, and prints nothing for a program. The same agents are in that answer.
- A command goes by its path below `commands`, with a colon between two folders (`/one:two:within`), and a skill by the name
  in its header and by its folder's. Where the header's has a space in it, the folder's is the only one. A command with a space
  in its name is listed, and can't be called.
- 44 come with the program, which says so of each (`builtin`). Of the others it says whose they are at the end of what it says
  that they do: `(user)`, `(project)`. A command of the person's that is called like one of those 44 takes its place, in the
  list and when it is typed.
- `/clear`, which is `/reset` and `/new` too, has it begin anew in the same process. It says `conversation_reset`, then an
  `init` with the id of another session and an empty `result`. That session knows nothing of what was said. The one it left can
  be gone on with (`--resume`), and has all of it.
- `/usage` says what the session cost so far, and its tokens by model, also in a process that goes on with a session. Whether
  it says there what is left of a plan nobody can tell from this: nobody was signed in to one.
- A command is one where it is all that is in its message. It is none below other text, beside a picture, or in a message
  that says it was composed (`client_composed`). A name that the program doesn't know goes to its model as words, and so does
  a path.
- One that its model takes up is said back, and kept in the session's file, as its name and the words after that, each in a
  tag (`<command-name>`, `<command-args>`). What the model is told in its place is the file's next line, with `isMeta`. One
  that the program answers by itself, such as `/usage`, is never said back.
- A message before it that begins no turn (`shouldQuery: false`) changes nothing for it. That line has an `init` and a
  `result` of its own, with `num_turns: 0`, and with its `uuid` as the `user_message_uuid` where it was given one. If nothing
  else was told by then, the program says `idle` over it.
- Its model is told such a line together with the message, as a text right before that, and has it in later turns too. It
  sees a picture in it. An `@` and a path in it are replaced by that file, and one that begins with a command calls that, as in
  any message, unless it says that it was composed. A hook of the person's that is shown each message (`UserPromptSubmit`) is
  not shown this one.
- `--rewind-files` takes the name of the message, and not that of the line above it. A message from before a summary
  (`/compact`) is none of the session's to it any more, and for the summary it has no files.

Codex:

- `skills/list` names those of the folder (`.agents/skills`, `.codex/skills`), whether that is trusted or not, those of the
  person's, and those that come with it. One that the person switched off is not `enabled`. Of two with one name, the one that
  is named first is the one that is called. It keeps what it found in a folder: one that is written later is named only once it
  is told to read them anew (`forceReload`).
- It takes a skill by a `$` and its name, wherever in the text that is, or as an input of its own (`skill`), and puts the
  skill's text before its model. A name that no skill has is words. Behind the `$` a name ends at the first space, so a skill
  with a space in its name can be given as an input alone.
- It looks for none in a message that is put into its thread beside a turn (`thread/inject_items`). Its model is told that one
  with the next turn, and has it in later ones, in a copy, and once the thread was opened again. A turn may say nothing itself
  then (`input: []`).
- `thread/read` has no such message, and no message of a turn that said nothing. `thread/list` leaves a thread out until
  something was said in it.

## Who is signed in

- `claude auth status --json` says `loggedIn`, and by what: `oauth_token`, or `api_key_helper`. No address was seen, for nobody
  was signed in with an account. With nobody it says `none`, and ends with exit code 1.
- `account/read` of Codex has no account, and `requiresOpenaiAuth` says whether one is needed: with a provider of one's own it
  is not.

## Which version it is

- Claude Code says so in its answer to `initialize` (`claude_code_version`), before it is told a message. Up to there it says
  nothing but what the hooks of a start do, and `ui_invalidate`. Where it can't go on with the session that it is given, it
  ends without that answer.
- Codex says so in its answer to `initialize` too, behind the name of the app that asks: `apack/0.174.0 (…)`, in `userAgent`.

## What else was unlike what the app took for granted

- An error of the model's API ends a turn of Claude Code with `success` and `is_error`. `error_during_execution` came only
  where it was to go on from a message that the session doesn't have.
- `/context` writes a count as `2k`, as `~480` and as `< 20`.
- Claude Code keeps a session under the path that its folder really has, also where it was started in it by a link.
- `codex exec --json` prints what went wrong, and what it writes where an error belongs is something else. The words of a
  provider's error can be JSON.
- Codex says nothing of a command that its sandbox stops at once.
- Codex wants `initialized` without parameters.
- A folder that is added to the person's configuration (`sandbox_workspace_write.writable_roots`) is for the threads of Codex
  that begin after that. One that is there already doesn't get it, by `reloadUserConfig` or opened again in another app server.
- A mistake in the person's `config.toml` has Codex refuse `thread/start`, `thread/resume` and `thread/fork`, as well as
  `config/read`, each time with the place it is at. One in the file of a repository that isn't trusted counts for nothing.
