```text
# Goal: what a person does with Claude Code and Codex elsewhere, they can do in apack

Implement docs/goals/goal-agents-at-parity.md. Follow CLAUDE.md and docs/AGENTS.md.
Read Scope, Current handoff, Decisions, Parity, Phases and Constraints before continuing.
The initial survey was made at 27f8e87352 on master; inspect current code before relying on it.
Take the phases in order. Each lands by itself, with its rows of the parity table brought up to date.

Finished when:
- Every row of the parity table is done on current source, for each agent that has the thing.
- The checks each phase names pass, npm run chain passes, and the evidence is recorded.
- Help, the guides and docs/references describe what there is.
- Outcome is recorded, completed work archived, links repaired and closure committed.

Commit usable checkpoints as you go. Do not expand or reduce scope without user authorization. Start no real agent
without the owner's word, copy nothing from pull request 390, and publish, push or open nothing unless asked.
```

# Agents at parity with their own apps

Status: phase 1 is written since 2026-12-30 and the pickers of phase 4 since 2026-12-31. Both wait to be merged.

## Scope

A person who works with Claude Code in Claude Desktop or in a terminal finds in apack's chat what they use there, as a part
of this app and not as a window onto that one: in its own controls, beside its threads, code, terminals and flows. The same
goes for Codex, for whatever Codex has.

[Pull request 390](https://github.com/apackdev/apack/pull/390) set out for the same, on the app as it was before it was
rewritten. What it let a person do is where the list below comes from, and
[each thing it had](../references/evidence/pull-request-390.md) is listed with what becomes of it. How it did it is not taken
over, for the reasons in [the decision](../references/adr/agents-by-their-own-protocol.md): it ran one release of Claude Code
in a hidden terminal and read that one's dialogs out of it. Nor can it be merged, for the feature it changed is another one
now.

**Here already**, and so not in the table: thinking, images and files, sent messages brought back, dictation, summarizing,
goals, other folders an agent may use, questions answered in own words, a plan carried out in a new thread, and the agent's
own sessions listed, resumed and imported. With Claude Code, which makes it itself, also a worktree for a thread.

**Surveyed** at `27f8e87352`, on 2026-12-30: this repository, Claude Code's documentation, the published types of its SDK
(0.3.358) and the source of Codex's app server. No real agent was started for that. What one does was
[recorded](../references/evidence/agents-at-parity.md) since, for phase 1, and what is said of one for the later phases is
what its maker says.
Entry points: `packages/default-setup/src/features/agents` (`be/provider.ts`, `be/turn.ts`, `be/providers/`), the chat in
`src/features/threads/fe/chat`, and the blocks in `src/extensions/blocks`.

**Left out**, each for its reason:

- *Teams of agents*: Claude Code has them in a terminal alone.
- *The sessions Claude Code's command line keeps in the background*: a thread goes on here without being looked at. One that was
  started there is taken up with `/resume`.
- *Sessions in the cloud, on a phone or on another machine, and talking with one aloud*: they are services of the maker's.
  Threads run where the app does, and dictation is here.
- *Control of the screen, of the person's own browser or of the iOS Simulator*: tools with a reach of their own, which would
  need a design first.
- *A pull request that is kept going by itself* (*Auto-fix* in Claude Desktop, `/steward` in a terminal): nothing tells a
  desktop app that a check failed (decision 11). From phase 7 on, a click hands one over.
- *Tools of the app's for an agent*, such as its browser, its terminals and its threads: wanted, and
  [a goal of its own](#deferred), for a page an agent reads can tell it what to do.
- *The looks and keys of the command line*: themes, status line, Vim mode, key bindings, its editor. The app has its own.
- *Channels*, by which a chat app writes into a session: a flow does that here, from phase 8 on.
- *Screens for administrators, and publishing plugins*: nobody who uses this app needs them yet.

## Current handoff

- Phase 1 is in [pull request 764](https://github.com/apackdev/apack/pull/764), with this document,
  [the design](../plans/agent-sessions-that-stay-open.md) and
  [the decision](../references/adr/agents-by-their-own-protocol.md). The pickers of phase 4 (*Under the message*) are on the
  branch `session/agent-pickers`, which goes on from there.
- The installed programs were recorded on 2026-12-30 and 31, Claude Code 2.1.335 and Codex 0.174.0, with
  `npm run record:agents`.
  [What they do](../references/evidence/agents-at-parity.md) is written down. The specs play every recorded turn to the app,
  and those that play the fake programs refuse what no recording has.
- Done, and shown by the recordings: *What Claude Code asks all the same*, *What Codex asks all the same*, *What is read and
  fetched unasked*, *The programs a repository names*, *Taking a Codex thread back*, *What Codex is asked beside a thread*,
  *What a turn cost*, *What goes on in the background*, *Its skills and commands*, *Why nothing happens*, *A wide table*, the
  oldest version of each agent (decision 10), and of phase 4 *Under the message*.
- Next: phase 2.

## Decisions

1. **The documented protocol, and nothing else.**
   [Why, and what that gives up](../references/adr/agents-by-their-own-protocol.md).
2. **The contract first.** What an agent can do is a member of `AgentProvider`, and every agent has it or says that it has
   not. The chat draws what the contract says and knows no agent by name. A thing that one agent alone has shows only there.
3. **A session stays open between turns.** [The design](../plans/agent-sessions-that-stay-open.md).
4. **The app's own place for each thing.** A command that opens a dialog in the terminal leads to where the app has that:
   `/usage` to Usage, `/model`, `/effort`, `/fast`, `/plan` and `/permissions` to the pickers under the message, `/tasks` to
   what runs, `/btw` to a side question, `/clear` to a new thread. Each phase adds the commands that lead to what it makes.
   What the app has no command for goes to the agent as it was typed.
5. **A repository's own programs run once the person said so.** There is one list of trusted repositories, the one git asks
   for already (`TrustedRepository`), since to trust a repository's hooks is to trust its code. A folder outside any
   repository counts as one. Nobody is asked about a repository that names nothing to run, but for the start into a new
   worktree: what that will have in it nobody has read by then.
6. **The mode is the agent's to apply, and what it asks is the person's to answer.** The app tells an agent which mode holds
   and answers nothing in the person's place. To choose *Everything* is an answer to what the mode alone made the agent ask.
   What any other mode allows, no code here knows.
7. **What is said while an agent works is read between two of its steps.** Sent with ⌘↩ (Ctrl+Enter), it waits until the turn
   is over, as in Claude Code's desktop app.
8. **A bare no stops, and a no with words goes on with them.** Today every no ends the turn, but for a plan that is to be
   changed.
9. **Nothing waits without a word.** What keeps a turn from going on is said in the chat for as long as it does.
10. **One oldest version of each agent**, the oldest that was recorded: Claude Code 2.1.335 and Codex 0.174.0. Of an older one
    the app says that it has to be updated, and how.
11. **No clock asks GitHub.** Nothing tells a desktop app that a check failed. So the state of a pull request is read when
    its page opens, when the window comes to the front, and when an agent's turn has pushed.
12. **Planning is one of the modes**, and has no switch of its own. An agent names its modes: Claude Code those it has itself
    (*Ask*, *Edits*, *Plan*, *Auto*, *Everything*); Codex *Plan*, and sets of what its panel holds one by one (who approves,
    and what the sandbox lets it change). What an approved plan goes on in is chosen as it is approved.
13. **A new thread starts in *Edits*,** with either agent, until the person has new ones start in another. The owner said so
    on 2026-12-31. No key leads into *Everything*: it is chosen by its name.

### Open

1. **Who runs the real programs for the recordings of the later phases.** No test may, and no session does without being told
   to. [The script](../plans/agent-sessions-that-stay-open.md#recordings-of-the-real-programs) gives them a stand-in for the
   model and folders of their own, so it takes a word, and neither an account nor money. The owner gave it for phase 1 and for
   the pickers of phase 4, for as many runs as each took. Blocks the start of phase 2.
2. **How many sessions stay open that have nothing to do.** Decided by a measurement, made along with the recordings of
   phase 2.

## Parity

What a person can do, where they have it, and what there is of it here for each agent. A phase brings its rows up to date, and
the goal is done when both last columns say "done", or that the agent has no such thing. "Desktop" is the Code tab of Claude
Desktop, "CLI" Claude Code in a terminal.

| | What a person can do | Elsewhere | Here with Claude Code, 2026-12-31 | Here with Codex |
|---|---|---|---|---|
| **1** | Be asked what the agent still asks in the mode they chose | both | Done: asked with its reason, and another mode holds at once | Done, for an agent that Codex started too. *Auto-review* holds at once |
| | Be asked before it reads elsewhere, and before it fetches from a site | both | Done: asked about each, and before it searches the web, once or for the rest of the thread | It reads all. Its commands have no network until that is switched on, and it searches the web, in cached pages, from the start |
| | Be asked before a repository's own programs run | CLI | Done | Done |
| | Take a conversation back, or go on from the middle of it | both | Done | Done: Codex goes on in a copy that ends there |
| | See what a turn cost, and all of them together | CLI | Done: tokens and cost, with the agents it started. A turn that is stopped tells neither yet | Done: the tokens, with the agents it started. It tells no cost |
| | Pick a skill or a command, their own or one that comes with the agent | both | Done: in the list that opens with a slash, the folder's once that is trusted. What is about its terminal, or needs a session that stays open, is left out | Done: its skills |
| | See why nothing happens: trying again, a limit, a conversation being shortened | CLI | Done: each while it lasts, and why something was refused. It waits for no limit yet | Done: trying again, and shortening |
| | Read a table wider than the chat | both | Done | Done |
| **2** | Stop, and go on at once with all that was running | both | Stop ends the program and what it had running | Done: Stop ends the turn alone |
| | See what runs in the background, read it, and stop it | both | Its row says that it runs, and how it ended. It holds the turn up, or is ended after two minutes without work | Not shown |
| | Hear from the agent when that is done | both | In the same turn, which goes on until then | Its protocol names nothing of the kind |
| | See what fills the conversation | both | After each turn that is done, by one more start of the program | How full it is, and its protocol says no more |
| | Go on in a terminal, and come back | both | Opens in a terminal, with the whole of it even after a revert. What is said there does not come back | The same |
| **3** | Say something while it works, to be read at once or when the turn is over | both | One message waits for the end of the turn, and the next one replaces it | The same |
| **4** | Change model, effort and mode where one writes, planning among the modes | both | Done, and its fast mode. Another mode holds at once | Done, and its fast mode. Who decides changes at once, and the rest of a mode with the next turn |
| | See and choose where one writes: the folder, the branch, a worktree | Desktop | The folder is shown, and chosen as a thread is begun. A worktree is chosen in the panel, and the branch is shown nowhere | The same, without a worktree |
| | Let it decide by itself what is safe (auto mode), and see what it refused | both | It is one of the modes, where it can be had. What it refused says why, and can't be allowed after all | It is one of the modes, as its own reviewer. What that refused is not shown |
| | See who asks and why, and allow something for good, for this session, project or everywhere | CLI | Who and why, and also for the session | Why, and also for the session |
| | Say no, and what to do instead, and have it go on | CLI | The turn ends, and a new one is told. A plan takes words | The same |
| | Change a plan by hand, and choose how it is carried out as it is approved | both | It is approved with the mode that it goes on in, here or in a new thread, or changes are asked for in words | The same |
| | Compare what a question offers | CLI | Names and descriptions, no previews | Done: it has no previews |
| | Keep its commands in a sandbox | CLI | With `/config`, for every session at once | Done |
| | Choose how it writes: short, explaining | CLI | With `/config`, for every session at once | It has no such thing any more: its `personality` changes nothing |
| | Run a command oneself, with the agent knowing what came of it (`!`) | CLI | It is sent to the agent as words | The same |
| | Name a file of the project while writing, with `@` | both | `#` names pages and threads. A file is attached, from a dialog or by dropping it | The same |
| **5** | See the MCP servers, add one, turn it off, sign in to it | both | `/mcp` prints a list, and adds and removes by the words of the command line | `/mcp` prints a list |
| | Answer what a server asks: a form, a link | CLI | Told no, and the chat says what was asked | The same |
| | Find, add, update and remove plugins | both | No | No |
| | See which skills, agents, hooks, permission rules and memory hold, from where, and change them | both | `/skills`, `/agents` and `/memory` print lists | `/skills` prints a list |
| **6** | Follow an agent that the agent started | both | A row for it and one for each tool it uses, without whose they are, or what it says | Not shown |
| | See what it means to do, and how far it is | CLI | A row for each time it changes the list | Not shown |
| | Have a hundred steps in a few lines, and the whole of a long output | both | A card that folds, with a row for each step and its output in a popover | The same |
| | See a picture that a tool gave, such as one of the screen | Desktop | Only the text beside it | Not shown |
| | Read a formula | Pull request 390 | It stands as it is written | The same |
| | Be offered what to say next | both | No | No |
| **7** | Write notes on the lines of a change or a plan, and hand them over together | Desktop | Words for the whole of a plan, none for a change | The same |
| | Have the findings of a review fixed one by one | Desktop | They are text | The same |
| | Hand over a failed check or a review comment | Desktop | Shown on the pull request's page, and handed to nobody | The same |
| | Put the files back with a revert, and see before which | CLI | Without what its commands changed, and which files it would change is said nowhere | The files stay as they are |
| | Ask something beside the conversation | both | A new thread, which stays | The same |
| **8** | Be told that a turn is over while in another app | Desktop | Only of what waits for an answer | The same |
| | Have an agent work on a schedule, or when something happens | both | A flow can ask an agent one question, without tools or a thread | The same |
| | Go on after a limit or a restart | CLI | The turn failed, and one writes again. One that waited for an answer goes on | The same |
| | Have the computer stay awake while an agent works | Desktop | No | No |
| | See what is left of the plan's limits | both | No | No |

## Phases

### 1. What is wrong today

**Deliverable.** The script that
[records the real programs](../plans/agent-sessions-that-stay-open.md#recordings-of-the-real-programs) (written), and with
its first recordings an oldest version of each agent (decision 10, written). One that is older is told nothing: the chat, the
`/` list and the screens that check an agent say so, with which program that is and the command that updates it, which goes by
what installed it (`be/versions.ts`). Each says which version it is as it is started, so no program is started for that, unless
it ends before it has said so: an older one may not know what it was started with. And these changes, each by itself:

- *What Claude Code asks all the same* (written). It asks about some things in every mode, and
  [which](../references/evidence/agents-at-parity.md#what-claude-code-asks-about) was recorded. In *Edits* they are a file
  outside its folders, and files such as the hooks of git; in *Everything*, removing the home folder, and what the person's
  own rules and hooks have it ask about. All it asks goes to the person with its reason
  (`be/providers/claude-code/requests.ts`), but for the file a plan is written down in. The program is told of another mode
  while it works (`retune` of `RunningTurn`), as a setting is changed and as a goal begins, pauses or ends, and with the
  answer where that is what changes it. How a running program is brought into *Everything*, and which mode follows a plan,
  stands in [the design](../plans/agent-sessions-that-stay-open.md#claude-codes-half). Choosing *Everything* also answers
  what is open, where the mode alone made it ask, which each request tells by its reason, or by giving none; and what it asked
  before it had read of that, once it says that it goes by it. Another mode answers nothing. Nor does a goal, which takes the
  session into *Everything* for its own turns: to what was asked before, nobody said yes. Where the person's settings, or a
  company's, forbid *Everything*, the chat says that it was not taken, and each question says why it comes.
- *What Codex asks all the same* (written). While its own reviewer decides, a person is still asked where a rule says that
  one has to, and where the reviewer comes to no decision. And an agent that Codex started asks in a thread of its own, which
  names the one it works for (`thread/read`). Both are asked in the turn, the second with what the agent is called
  (`app-server.ts`). *Auto-review* is told to a turn under way (`turn/settings/update`, experimental, from 0.156.0 on), and
  answers nothing that is open: it says who decides, and allows nothing by itself. The menu of the modes says what is asked
  all the same, and so does a goal, which takes a Claude Code session into *Everything*.
- *What is read and fetched unasked* (written). A web page or a file with instructions in it can have an agent carry away
  what it reads, since an address can hold that. So Claude Code is told of nothing it may do unasked but what the thread
  allowed, and asks by its own rules: before it reads most files outside its folders, before it searches the web, and before
  it fetches from a site, in *Edits* too. *Allow for session* stands beside *Allow* where the program proposes with what it
  asks how not to be asked again (`permission_suggestions`). The answer hands that back (`updatedPermissions`), the session's
  row keeps it, each start is given it (`rules.ts`), and the session's panel lists it and takes it back. A file that is
  attached can be read for that turn wherever it is, and nothing else opens with it. And in the place of an `@` and a path
  the program puts that file's content, asking nobody, for it takes a message for what its user typed. A line that holds a
  page, what another agent said, or the words of a flow or of a plan says that it was composed (`client_composed`), and then
  no file is read for it. That also keeps the program from naming its skills as the turn begins, so it is said only where
  there is an `@`, or a command that nobody typed.
- *The programs a repository names* (written). In a folder that nobody trusted, Claude Code runs a hook, a program for its
  key and the servers that the files there name as soon as it is started, and Codex trusts a repository by itself as a thread
  starts in it that may write there.
  [What each goes by](../references/evidence/agents-at-parity.md#what-a-repository-has-it-run) was recorded. So before the
  first turn in a repository the thread asks: this is what runs here or is allowed, and from which file it comes, which opens
  in the editor. Only what looks like a key isn't shown, and the question says where. A provider finds all that (`namedIn`),
  and takes for harmless only what is known to be. *Trust this repository* goes on, and puts it on the list that git asks for
  too, where a yes counts for the agents as well. It is none for git where git can't say what it would run there. *Work
  without trusting it* starts the agent without what is the repository's, for this thread and until that is taken back in the
  session's panel: Claude Code with the person's own settings alone (`--setting-sources user`), which leaves out the
  project's instructions, skills and permission rules too, as the question says; and Codex with the word that none of its
  folders is trusted (`projects`, in the `config` a thread is started with) and with who is asked (`approvalPolicy`), for
  without that it asks before each command there. What a repository comes to name in the middle of a turn, with a branch that
  the agent checks out for example, is asked about before the next one: Claude Code would go by it at once, and is told to
  ask the app before (`ConfigChange`). What has no turn to ask in runs nothing of a repository's that isn't trusted, and no
  hook at all where the app reads how full a session is. A folder that is added to a thread brings its commands and skills to
  Claude Code, which asks about that in its own terminal alone. It is added for its files, so the app asks nothing there:
  where the folder has something that would run, and isn't trusted, the program is given its files and no more
  (`additionalDirectories`), which `/add-dir` and the `/` list say.
- *Taking a Codex thread back* (written). Codex removed `thread/rollback` in 0.156.0, by which the app cut a thread. So a
  revert, and a fork from any message but the last, ended in a notice and a new session that was told what is left. Both go on
  in a copy now, as with Claude Code. It ends right before the first turn that goes (`thread/fork` with `lastTurnId`), and so
  has what was said in the session elsewhere until then, as in a terminal. Both agents keep the one before it, and `/import`
  leaves that out. By Codex's own tests a copy calls its turns what they were called, so it can be cut again. One that ends
  before the thread was shortened has all that was said by then. One that ends after that stays short, for the app keeps the
  name of the turn that shortened it too. What Codex names in place of the lost request, `thread/revert`, refuses a thread
  whose history it doesn't keep in pages. A session of either agent that can't be copied is given up once another has begun in
  its place, and no sooner: a mistake in the agent's configuration, over which it doesn't start at all, costs the thread
  nothing.
- *What Codex is asked beside a thread* (written). A commit message, a recap, the question of a flow and whatever else has no
  thread goes to `codex exec`. The app gave it an option that the program has in a terminal alone (`--ask-for-approval`), and
  `exec` refuses that, so nothing was answered. That nobody is there to be asked is a word of its configuration now
  (`approval_policy`), and the fake program refuses what the real one does.
- *What a turn cost* (written). `total_cost_usd` is what a session of Claude Code has cost so far, also where it was gone on
  with or copied, and the app took that for the turn's. The tokens beside it (`usage`) leave out the agents that the turn
  started. One field has both, for each model and since the `result` before it (`model_usage_since_last_result`), so the app
  adds that up. [No documentation names it](../references/adr/agents-by-their-own-protocol.md#decision): a turn without it
  tells no cost, and nothing else changes. Codex says after each answer what its thread has used since it began, and says that
  again as it opens a thread or begins to shorten it, which the app counted once more. Now a turn is told what came since the
  count before, and also what the agents used that Codex started for it, for each of their turns names the one that it is work
  for (`rootTurnId`). It tells no cost. A turn of Claude Code that is stopped tells nothing, for its program is ended before
  it says; that comes with a session that stays open. The fake programs count as the real ones do, and what the app makes of
  every recorded turn is held against the program's own totals.
- *What goes on in the background* (written). Claude Code has the agents that it starts work in the background, and goes on
  with its reply. The app closed the program's input as that reply was over, and with a closed input nothing more can be
  asked: such an agent was refused what it wanted from there on, and so was the model in what it did about the agent's report.
  Its row said that it was done as soon as it had begun, and showed a note that is for the model alone. Now the program is
  asked to say what it does (`CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS`), and its input is closed once it is idle. [That waits
  for its agents, and not for a command that it left
  running](../references/evidence/agents-at-parity.md#what-goes-on-in-the-background), so the app waits for one as long as it
  works. The row of an agent, a command or a workflow runs until that is over, and then has what came of it.
- *Its skills and commands* (written). The `/` list had what the app does and the pages, and nothing of the agent's. Now that
  stands below them, with the agent's name: the person's own, the project's, and what comes with the program, such as `/init`
  and `/code-review`. Claude Code names them in its answer to `initialize`, and Codex in `skills/list`. The program is asked
  each time the list is opened, which takes Claude Code 0.7 s (2026-12-30), and what it said last stands meanwhile. No hook
  and no server runs for that. In a folder that isn't trusted Claude Code goes without the project's, and the list says so.
  Codex goes by them either way. What is of no use here is left out too: what is about its own terminal, such as `/color`,
  and what needs a session that stays open, such as `/loop`. Of two with one name, the app's own is meant before a page, and a
  page before the agent's. `/new` and `/clear` start another chat with the same agent in the same folder. Claude Code has a
  third name for that, `/reset`, and would go on in a session that knows nothing, below all that the chat shows. So the chat
  keeps the session it had, and says how another is started.
  What is chosen goes to the agent as it is written, and not through the app's own commands. Claude Code takes a message for a
  command only where nothing else is in it, so what was said before, what is attached and pictures go above it, in a line of
  their own that begins no turn (`shouldQuery: false`), and its model is given that with the message. Codex finds a skill by a
  sign of its own, which goes in the place of the slash, and is handed the skill with that (`own-command.ts`,
  `codex/skills.ts`). It looks for that sign in all that a turn says, and so a turn says what the person typed. The rest is put
  into its thread before that (`thread/inject_items`). What nobody typed, such as a message of a flow, calls nothing.
- *Why nothing happens* (written). While an agent tried again, or shortened the conversation, the chat went on saying
  “Thinking…”, or nothing. Now it says so below the reply, for as long as that lasts
  ([`delayed`](../plans/agent-sessions-that-stay-open.md#the-contract)): that the model is overloaded, or can't be reached,
  and when it is asked again, where the agent says when. What was refused says that at its step, with the rule that refused
  it, and what was only cut short is told apart from it. What Claude Code says in a `rate_limit_event` is not read, for its
  documentation leaves open what its words and its times mean. It has a line of its own for a limit that it waits for
  (`usage_limit`), and that is read. But without a terminal it waits for one only where it is told to
  (`CLAUDE_CODE_RETRY_WATCHDOG`). As the app starts it, a limit ends the turn, with an error that says which it is and until
  when. To wait for it, and go on then, is a choice of the person's that can come with a session that stays open.
- *A wide table* (written). The box around a message cut off what was wider than it: of a table with twelve columns, a chat
  of 640 pixels showed eight, and the rest couldn't be reached (measured with the app's stylesheet on 2026-12-30). Now it
  scrolls, as the one in an editor does.
- *What else the recordings showed* (written). The app looked for Claude Code where an old installer had put it, whose program
  nothing keeps up to date, and now it doesn't. How full a session is was not shown, for the program writes some of its counts
  as `~480` or `< 20`. To read that, and to put files back, ran the person's own hooks for the start and the end of a session
  each time. Why a model refused came to the chat as the JSON that Codex passes on, and a command as the whole line of the
  shell. And an agent could still be started as the app was closing, with nothing to end it.

**Done when** each is a spec, with the fake programs where an agent is in it:

- An edit outside the folder is asked about in *Edits*, and so is a git hook. Removing the home folder is asked about in
  *Everything*. A mode that is chosen in the middle of a turn is told to the program.
- What an agent asks that Codex started is the person's to answer, and so is whether Codex may use the tool of a server.
- A file outside the folder is asked about in *Ask*, and so is a site, in *Edits* too; each once only where the thread allows
  it, and again once that is taken back. A file that is attached is read, and the one beside it is asked about. The line in
  which the app puts a page says that it was composed.
- A first turn in a repository with a hook starts no process before the answer, which an end-to-end test gives. A second one
  does not ask again, and nobody is asked about a repository with nothing to run. A folder that is added brings its files
  alone, where it has something that would run and nobody trusts it.
- A Codex thread that was taken back, or gone on with from the middle, knows what is left and nothing else.
- Codex answers a question that belongs to no thread, given only options that its `exec` has.
- The turns of a session that was begun here add up to its last total, tokens and cost, and one after a fork or a cut counts
  itself alone. A turn that a fork copied counts in its thread, and once in Usage.
- What an agent asks that works on after the reply is the person's to answer, and its row runs until it is done.
- A skill of the folder is offered and runs, also after a change of agents, and the message after it still finds an agent that
  knows the earlier talk.
- Trying again, waiting for a limit and shortening the conversation each show while they last, and a refusal stays.
- The last column of a wide table can be scrolled to.
- An agent older than the oldest that was recorded takes no turn, and the chat says how it is updated.

### 2. A session that stays open

**Deliverable.** [The contract, the runner and both agents' halves](../plans/agent-sessions-that-stay-open.md). What a person
notices: Stop ends the turn and nothing else, and the next message goes to a program that is there. What runs in the
background is listed at the thread, with its output and a Stop of its own: commands, agents, workflows. A turn the agent
begins itself shows as one, with what it is over. The app asks before it quits, updates or reverts while something runs. And a
conversation that went on in a terminal is in the thread when they come back.

It lands in three steps: the contract, with both agents behind it as they work today; Claude Code in one process, with what
runs beside its turns; the terminal and back.

**Dependencies.** The recordings of this phase.

**Done when** the design's cases for it pass for each agent that has the thing, a fake program says nothing that no recording
has, but for [what needs an account](../plans/agent-sessions-that-stay-open.md#recordings-of-the-real-programs), the tour
goes through, and an end-to-end test stops a command that outlived its turn.

### 3. Saying something while it works

**Deliverable.** A message goes to the agent as it is sent and stands where it was read. Sent with ⌘↩, it waits until the turn
is over. Several may wait, each with a way to take it back: always where it waits here, and where the agent has one otherwise.

**Dependencies.** Phase 2, and the recordings of this one.

**Done when** the design's cases for it pass, and an end-to-end test sends two messages into a turn, takes one back, and has a
third go once the turn is over.

### 4. What it asks, and how far it may go

**Deliverable.**

- *Under the message* (written): the agent, its model, and its mode, each a picker with what the agent has. The model's holds
  the effort too and, where the model has it, fast mode. The mode's holds planning, and is colored where the agent does
  everything unasked. Shift+Tab goes through the modes, as in both command lines, but not into that one. `/model`, `/effort`,
  `/fast`, `/plan` and `/permissions` choose the same from within the message, and are told to no agent. A mode holds at once
  with Claude Code. With Codex who decides does, and the rest of it by the next turn, as another model does with both. So
  words after `/plan` have to wait there until a turn is over: it would plan the rest of that first, and carry them out
  unplanned once that plan is approved. A right click says what new threads start with, as it does for the agent.
- *Where it works* stands there too: the folder, its branch, and whether that is a worktree. Each can be chosen until the
  thread has begun.
- *The panel* keeps the rest, and gets two that Claude Code has: a sandbox, in which its commands change nothing outside the
  folder and reach only sites that are allowed (macOS and Linux), and its output style.
- *Auto mode*, where the account and the model have it. What it refused is listed with the reason, and can be allowed. A goal
  can go by it in place of *Everything*. Where the agent goes back to asking, the app shows what holds and not what was chosen.
- *A permission* says which agent asks and why, in the agent's words, and offers what the agent proposes to allow for good,
  each with where that is kept: this session, this project for you, this project for all, or everywhere.
- *A no with words* goes to the turn that asked. What is typed while it waits is such an answer,
  [whatever it waits for](../plans/agent-sessions-that-stay-open.md#what-is-typed-while-it-waits).
- *A plan* can be changed by hand, and is approved with how it is carried out: asking for each edit, allowing edits, or by
  itself. The agent goes by the plan as it was approved.
- *A question* shows the previews of its options side by side. One that the agent goes on without an answer to, as Codex's
  newest models ask it (`request_user_input_async`), has its options to choose from as well, and what is chosen goes to the
  agent as a message. Today it stands in the reply as text.
- *`@`* names a file of the folder, found by the search Code has, or one of the agent's own agents, as `#` names a page or a
  thread. Of a file the agent is told as of one that is attached.
- *`!`* before a line has the app run it in the thread's folder, as the person's own command. What comes out stands in the
  chat, and the agent hears of it with the next message.

**Dependencies.** Phase 3, for what is typed while it waits, and the recordings of this one. The pickers needed phase 1
alone. What a permission says, the previews, `@` and `!` need nothing.

**Done when** each is a case both agents pass or are said not to have, the design's among them; the agent doesn't ask again,
in a new session either, about what a rule allows; and an end-to-end test changes the permission in the middle of a turn and
the model for the next.

### 5. What it has

**Deliverable.** A page for each agent, for the folder of the thread, opened from the session's panel and from Settings:

- *MCP servers*, with their state and why one failed; on, off, connect again, and sign in, which opens the maker's page. One
  is added with what `claude mcp add` takes, or on a Mac taken over from Claude Desktop, in the dialog that Claude Code
  has for it in a terminal.
- *What a server asks* is a request of the turn: a form of fields, or a link that is shown whole before it is opened.
- *Plugins*: found, with what each holds before it is added, then updated, turned off and removed, by the commands the agent
  documents. Open sessions take up the change.
- *Skills, agents, hooks, permission rules and memory*: which hold and from where, each opened in Code to change it, for the
  app makes no editor of its own for a file it can open. A rule that was allowed for good is taken back here.

**Dependencies.** Phase 2, for the state of a server between turns.

**Done when** a server of the tests' own is seen to fail, is mended, asks for a form and gets it; a plugin from a folder of
the tests is added, used, turned off and removed; and `/mcp`, `/plugin`, `/skills`, `/agents`, `/hooks` and `/memory` lead
here.

### 6. Seeing the work

**Deliverable.** An agent that the agent started has a conversation of its own, opened beside the chat from its row, while it
runs too (Claude Code says it with `forwardSubagentText`). The list of what it means to do is one list that fills in. Steps of
a kind are one line that opens, a long output is kept whole and opens in a tab, and a picture that a tool gave is shown with
its step. Formulas are set. What the agent suggests to say next stands in the empty field, to be taken with Tab.

**Dependencies.** None.

**Done when** a turn of two hundred steps and three agents draws while what is being read stays where it is
([what a reply costs to keep](../plans/streamed-reply-writes.md) still holds), and each has a frontend spec.

### 7. From work to review

**Deliverable.**

- *Notes on lines*, in the changes of a turn, the changes of a folder, a file and a plan. They gather, and go to the agent
  together, each with its file, its lines and what stands there.
- *Findings*: what a review reports is a list, each with its place in the code, and *Fix* hands over one or all.
- *A pull request*: a failed check goes to an agent with the part of its log that says why, and a comment with its place, in
  a thread that works on the branch.
- *A revert* says first which files it would change, and puts them back from the copies the app takes as each turn begins
  (`be/changes.ts`, `be/take-back.ts`), for both agents. Those hold what a command or a started agent changed, which Claude
  Code's own copies do not. It asks about a file that may hold the person's own work, as taking back one turn does today. A
  folder outside a repository has no copy of the app's, and one is dropped after 14 days: there Claude Code's own are asked
  for (`rewind_files`), which says beforehand what it would change as well.
- *A side question* is answered in a panel beside the conversation, without tools, by a copy of the session that is kept
  nowhere (`--fork-session` with `--no-session-persistence`, `thread/fork` with `ephemeral`).

**Dependencies.** None.

**Done when** notes on two files arrive as one message that names both places; a finding is fixed and marked so; a failed
check of a repository of the tests is handed over with its log; the files that change with a revert are the ones it named, one
that a command wrote among them; and neither the thread nor the agent knows of a side question.

### 8. While they are away

**Deliverable.** A turn that ends while the person is in another app is told by the system, as what waits for an answer is,
and can be turned off. A flow can say something to an agent in a thread, new or not, and goes on with the answer. Flows start
on a schedule or an event already, so this covers scheduled tasks. A turn that a limit or a restart cut off has *Go on*.
Where the person wants it, the computer is kept awake while an agent works. The limits of the plan stand beside the
conversation's own, where the agent says them, and `/usage` leads there. Until then Claude Code answers that itself, with what
the session cost.

**Dependencies.** None. Claude Code tells of its limits with each turn; to ask for them at any time is marked experimental,
and is used only where it is there.

**Done when** each has a spec, and an end-to-end test has a flow on a schedule give an agent work in a thread.

## Evidence

Each phase records its own under `docs/references/evidence/agents-at-parity.md`, made with the first of them. What this
survey rests on, all of 2026-12-30:

- *Read in Claude Code's documentation*: [what runs before a folder is trusted](https://code.claude.com/docs/en/permissions),
  [what each mode still asks](https://code.claude.com/docs/en/permission-modes),
  [what each tool asks](https://code.claude.com/docs/en/tools-reference),
  [what a path after an `@` does](https://code.claude.com/docs/en/common-workflows),
  [what a resumed session's cost holds](https://code.claude.com/docs/en/agent-sdk/cost-tracking),
  [a message during a response](https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode),
  [the program without a terminal](https://code.claude.com/docs/en/headless),
  [its commands](https://code.claude.com/docs/en/commands),
  [its sandbox](https://code.claude.com/docs/en/sandboxing),
  [which files it keeps copies of](https://code.claude.com/docs/en/agent-sdk/file-checkpointing) and
  [an address of one's own for the model](https://code.claude.com/docs/en/llm-gateway), as
  [Codex has it too](https://learn.chatgpt.com/docs/config-file/config-advanced).
- *Read there for the pickers*, on 2026-12-31: [its models and efforts](https://code.claude.com/docs/en/model-config) and
  [its fast mode](https://code.claude.com/docs/en/fast-mode).
- *Read in Codex's published source*: `thread/rollback` is in the protocol of 0.155.0 and not in that of 0.156.0, nor in any
  read since, up to 0.180.0. It was the only one of the 29 names the app used of that protocol that is gone. Its `exec` has
  had no `--ask-for-approval` in any release read, from 0.100.0 on. Codex's own text on its app server has the rest that is
  said of it here.
- *Tried with the fake programs, before phase 1*: asked in *Edits* to change a file outside the folder and a git hook, and in
  *Everything* to remove the home folder, the app answered yes and showed nothing. In *Ask* as in *Edits* the program was
  started with `Read` and `WebFetch` allowed, and what a page said after an `@` was told to it like the person's own words. The
  fake Codex still took `thread/rollback` then: without it 18 specs of reverts and forks failed.
- *Seen in Claude Code's desktop app*, in a picture of what stands under its input while an agent works: the folder, where it
  runs and the branch on the left, the model with its effort and the mode on the right, and the words "⌘⏎ to queue". It has no
  switch for planning.
- The table's width was measured. No real program was started for any of this: what they do is
  [recorded](../references/evidence/agents-at-parity.md) since phase 1.

These files of pull request 390, at `85eeb8e096`, speak the documented protocol. They are worth reading for the cases they
came to handle before the same thing is written here, and nothing else of it is a source: in
`packages/default-setup/src/features/code/be/services/claude-code/`, `conversation.ts` (when a message counts as read, and
what a result ends), `nested-activity.ts` (what an agent that was started says), `background-tasks.ts`,
`session-controls.ts` (what a revert would change), `plugins.ts` and `mcp.ts`; and `mcp-elicitation-form.ts` and
`print-mcp-authentication.ts` in `src/features/code/common/`.

## Deferred

- **The app's browser, terminals and threads as tools of an agent**, and a page an agent checks its own work on. Design
  first: what an agent reads there can hold instructions, so what it may do with them, on which sites, and who says so comes
  before any tool. It would be taken up after phase 4, whose permissions it needs.
- **An MCP server's own pages in the chat.** They wait for the way to keep foreign pages apart that
  [pack isolation](goal-pack-security-isolation.md) decides.
- **A third agent.** Nothing here is in its way: it is a folder in `be/providers/`.

## Constraints

- No test starts a real agent, and none reads or writes `~/.claude` or `~/.codex`.
- What a person types for an agent as a secret goes to that agent alone: into no draft, no row, no log and no event.
- No session is in the mode that asks for nothing unless its owner chose that, or set it a goal and was told.
- The agents are called by their names in text, and the app uses no logo or name of theirs as its own.
