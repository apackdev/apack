# Agent sessions that stay open

Status: proposed, 2026-12-30. It is the design of phases 2 and 3 of [agents at parity](../goals/goal-agents-at-parity.md), of
the recordings each phase goes by, and of what becomes of a message that is typed while an agent waits (phase 4).
Scope: the contract every agent fits (`provider.ts`), the runner of its turns (`turn.ts`) and both agents' halves, all in
`packages/default-setup/src/features/agents/be`. The feature `terminal` gets two things for
[the way there and back](#to-a-terminal-and-back).

## What there is today

A turn of Claude Code's is a process. It is started with the session it goes on with, told one message, and its input is
closed once it says that it is idle. So between two turns there is nobody to ask, and nothing can go on. Codex's app server
is one process for all its sessions, but the app hears of one only while a turn of its own runs in it.

- A message that is sent while an agent works waits until the turn is over. One waits at most.
- Stop ends Claude Code's process, and with it what that had running.
- What it left running in the background holds the turn up until it is done, and can ask until then. A command that does
  nothing for two minutes is ended with the turn, and one that works on and on is ended by Stop alone.
- Another model, effort or speed holds from the next turn on.
- How full the conversation is, a second process is started for after every turn that is done, and its answer is a text that
  `context.ts` takes apart.

## The contract

`start`, `compact` and `readWindow` go. In their place:

```ts
/** Opens the session `ref` names, or a new one. It stays open until it is closed, or goes by itself */
open(session: SessionInput, sink: SessionSink): Promise<RunningSession>;

export interface RunningSession {
  /** Says what a turn is told. It begins that turn, or is read between two steps of the one under way */
  say(turn: string, told: TurnInput): void;
  /** Has it shorten the conversation to a summary, in this turn. `words` say what to keep */
  compact(turn: string, words?: string): void;
  answer(requestId: string, answer: RequestAnswer): void;
  /**
   * Ends the turn under way where it is, with a no to what it asks, and all that was said and not read. What runs beside
   * it runs on
   */
  stop(): void;
  /** Has it go by what it is set to as of now. Rejects where it has to be opened anew for that */
  retune(): Promise<void>;
  /** Ends it, and what runs in it. Settles once nothing does, and the sink knows the name of each turn that began */
  close(): Promise<void>;

  // Only some agents can do these, and the chat offers each only where it is there
  /** Takes back what a turn was told. False where it was read by then */
  takeBack?(turn: string): Promise<boolean>;
  /** How full the conversation is, asked for beside a turn */
  window?(): Promise<ContextWindow | undefined>;
  /** What something it runs beside its turns has written so far, and an end to it */
  outputOf?(task: string): Promise<string>;
  stopTask?(task: string): Promise<void>;
}

export interface SessionSink {
  session(session: { ref: string; cwd?: string }): void;
  /** What answers in it, as far as the agent says */
  runsOn(on: RunsOn): void;
  startsOver(why?: string): void;
  /** What it has in this folder, as it says when it is opened: its commands, its models, its agents */
  has(what: AgentInventory): void;
  /**
   * A turn begins, and this gives the sink that hears it. It is one that was said, by its id, or one the agent began
   * itself, and `because` says over what. One that was under way has ended by then
   */
  turn(began: { id: string } | { because: string }): TurnSink;
  /** Something it runs beside its turns: all of it as it starts, then what is new */
  task(id: string, task: Partial<AgentTask>): void;
  /** It ended without being told to */
  gone(why: string): void;
}

export interface AgentTask {
  kind: 'command' | 'agent' | 'workflow' | 'timer';
  title: string;
  state: 'running' | 'done' | 'failed' | 'stopped';
  startedAt: number;
  /** Of a timer: when the agent means to go on by itself */
  at?: number;
  /** Files it changed, by path */
  changed?: string[];
}
```

- `TurnInput` no longer extends `SessionInput`. It is the text, the images, what the session has not heard, and all that was
  said in the thread before. What it was told since it was opened, a session has heard, also where that turn has no name of
  the agent's yet (`said.ts` goes by the name today). Whether it plans is no part of it: that is one of the modes a session is
  set to (decision 12 of [the goal](../goals/goal-agents-at-parity.md#decisions)), and `retune` goes for it too.
- `say` and `compact` are given the id of the row `Turn`, and not of a message, for some turns have none: a step towards a
  goal, one that is taken up again after a restart, a summary.
- What a `TurnSink` hears of the session goes to the session's sink. It keeps the rest, and that nothing is heard after
  `ended`. The end of a turn says one thing more, `wentOn`, beside its outcome: the next message began at once.
- A `TurnSink` also hears why nothing comes for now, `delayed(by?: TurnDelay)`, and with nothing that it goes on. Phase 1
  added it. And it hears when the agent begins with what the session is set to by then, `begins()`, where that goes on so
  whatever else is chosen meanwhile. Codex does, and begins once more as it carries out a plan. The pickers added it.
- Of what a session `has`, its models are stored (`AgentModels`), for the pickers show at once what the agent said last in
  the folder. The rest is not. The `/` list and the pickers are there before a first turn, for a program is started to say
  what there is in the folder as one is opened (`skillsIn`, `modelsIn`). Where a session is open, it says so itself.
- `fork` and `rewindFiles` stay with the provider, and open what they need themselves. Files are put back, and a thread is
  taken back, while the session is closed. A copy is also taken of one at work, which goes on. The provider's own `close`
  still ends what it keeps, as the app stops.

### A message that is read in the middle

**It ends one turn and begins the next.** So a message still has one turn and a turn one message, and the chat shows it where
the agent read it: what was written before stands above, what is written after stands below. The turn that ended this way
keeps its outcome, and its row says that it went on (`Turn.wentOn`). What follows a turn follows the last of them alone: one
diff of all they changed, what flows are told of the end, and the next step towards a goal, for which the word that it is
reached counts in each of them. A turn that is done, or fails, while the agent has the next message already goes on in the
same way: it begins on that at once, and leaves no moment to read what the first had changed.

A revert to such a message, and a fork just before it, cut a session at a place where the agent may not be able to. What it
can't keep it leaves out of `SessionLeft.kept`, and the thread tells it that again, as it does today. How each agent is cut
stands with its half.

### What is typed while it waits

Phase 4; until then it ends the turn, as today. Then it is the answer: the message is said first and the request is closed
after it, so that it is the next thing the agent reads, and the agent goes on.

| It waits for | The request is closed with |
|---|---|
| a permission | a no |
| a plan | that it is to be changed, as the message says. Codex asks about one between two turns of its own, so there the message begins the next, which still plans |
| questions | that they are answered in the chat, which Claude Code has a word for (`replied_in_chat`) |
| input with a secret in it | no answer. The message is said as one, and is never taken for the secret |
| a folder, or whether to trust a repository | nothing: there is no agent yet, and the turn gives way as it does today |

## The runner

- `running-sessions.ts` holds what is open, by the row of the `AgentSession`. It opens one when it is first needed, and
  again after one went by itself. The person is told of that only where it took something with it that was running.
- A thread is held for one turn at a time, as today, and from the first to the last of those that went on from each other.
- **A turn gets its place among the thread's as it begins** (`Turn.index`), as its message does already. A thread is cut by
  that place, and one the agent began itself may overtake one that waits.
- **What is sent while a turn runs goes to the session at once** (phase 3; until then one message waits for the end of the
  turn, as today), and is `queued` until the session says that its turn began. Several may wait. What begins a turn is
  `running` as soon as it is said, and `queued` again where the agent had just begun one of its own.
- **These wait until the turn is over instead**: a message that was sent to wait (⌘↩); one to the thread's other agent; one
  before which the agent has to begin planning, or be done with it, where it can't within a turn (Codex); one that needs the
  session opened anew, or a folder it may not use yet; one that is sent while the conversation is shortened or summed up;
  `/compact`; and the next step towards a goal.
- `retune` is called whenever what a session is set to changes: by the person, or by a goal that begins, pauses or ends. What
  an answer changes goes with the answer.
- `unqueue` asks the session (`takeBack`), and is refused where the agent was quicker. Stop takes back all that waits. A turn
  that was said before a Stop and begins after it is ended as it begins, one asked for while the session is still opening
  never begins, and what the agent had read all the same is forgotten like a turn the thread was taken back past
  (`dropTurn`). What was said to a session that went, and had not begun, is said to the next one.
- **Whatever an agent says, shows or asks while no turn is under way begins one**, with a row that has no message and says
  what it is over (`Turn.because`). So a request always has a turn, and that holds the thread. A turn isn't over while
  something it asked is open, for what an agent in the background asks outlasts the answer it was started for; and one that
  began for a request alone ends with that. Where the thread's other agent has it at that moment, what this one says is kept,
  and written once the thread is free. A goal goes on after such a turn as after any other.
- **What changed is read once, when the work is over**, from the copy of the folder that the first turn was started with, or
  from a new one where the agent moved to a worktree. Each turn has a copy, for a revert to it. One that was read in the
  middle, or that the agent began itself, has it made as it begins, so its first moment may be in it already.
- What a task changes while a turn runs counts as the agent's own in that turn's diff. Between two turns, what an agent
  changes is named on its task alone, and what a command changes nowhere.
- A task is a row, so that a view shows it. When the app starts, the ones that were running are settled with the turns.
- On a restart, messages that waited are cancelled, as today. One the agent had been given is forgotten like one the thread
  was taken back past.

### Which stay open

Always one with a turn, a request, a message that waits or a task. Beside those the ones last used, up to a number. No clock
closes one. **The number is not known yet**: what an open session takes while nothing goes on is not documented, and is
measured first, with the real program.

One without any of these is closed without a word when its thread is archived or deleted, when its agent is turned off or
given another program, and before it is cut or moves to a worktree. It is opened anew before its next turn where it was
started with something that has changed since: the instructions of the thread, what `retune` can't change, or a folder that
is new to it. A folder inside the one it works in is not new to it, and one it may no longer use goes with the next start.

**What closes a session while something runs in it asks first, and names it.** That goes for all of the above, for a revert,
and for quitting and updating the app. The command refuses with what runs, and the window asks and sends it once more with
the person's word. What no window sent, such as the next step towards a goal, waits for it instead, and the chat says for
what. Asking before quitting is new work in `packages/main`: `before-quit` asks nobody today (`ApiServer.ts`), and only the
notice of an update reads what is under way (`under-way.ts`). Archiving a thread ends nothing today.

A revert closes the session as it takes the thread, and waits for that before any file goes back. After *Summarize from here*
it is opened again at once, for how full it is then is what that was done for.

### To a terminal, and back

Two processes on one session mix two conversations in one file, as [was seen](../issues/ISSUE-claude-code-session-forks.md).
So *Open in terminal* closes the session here first. One with a turn under way goes there as a copy instead, and what is said
in that stays there. What the thread was taken back past is cut off before: today `commandFor` takes no notice of it, and a
terminal that is opened after a revert has the whole conversation.

A command of this feature opens the terminal, and the window that asked shows it. Today that window opens one and types the
command into it, and nobody hears of its end. So `CREATE` of the feature `terminal` takes a command, and `agents` is told
when that has ended; where the shell doesn't tell (`shellIntegration` is off), when the terminal is closed. While the
terminal has the session the thread says so, and a message that is sent here asks whether to end the terminal's program, or
go on here with a copy.

Once the command has ended, or when the thread is next opened, `sessions.read` gives what was said meanwhile, and the turns
the thread does not have are added to it. Each name the agent has for a turn is compared: of a Codex plan that was carried
out, the thread has one turn with two names. It has to leave out the lines the app itself puts above a person's words
(`USER_SAYS`), which it reads as theirs today. A terminal outside the app is not seen, as today.

## Claude Code's half

| | Today | Then |
|---|---|---|
| A message | a line of a process of its own, after the answer to `initialize` | a `user` line with a `uuid` of ours, in the process there is |
| It was read | | the line that says it back, or the first that names it (`user_message_uuid`), whichever comes first |
| Taking it back | | `cancel_async_message` |
| Stop | the process is ended | `interrupt` with `cancel_queued`. A process that neither ends the turn nor works is ended (`answerWhileWorking`) |
| Another permission mode | `set_permission_mode` in a turn, and the next one is started in it | `set_permission_mode`, between two as well |
| Model, effort, fast mode | the next process is started with them | `set_model`, and `apply_flag_settings`, which holds by the next turn |
| How full it is | a process that prints `/context` | `get_context_usage` as a turn ends, and for `/context` |
| What the app advises it for planning, and for working | among the instructions of each start | `planModeInstructions` and `appendSystemPrompt` of `initialize` |
| Tasks | `task_started` and `task_notification`, for the row of the tool that began one | those, `get_task_output`, `stop_task` |
| Putting files back, where the app has no copy of them | a process, by its exit code | `rewind_files`, which says beforehand which they are (`dry_run`) |

What to look out for. The first four are cases the client in [pull request 390](https://github.com/apackdev/apack/pull/390)
came to handle:

- One reader for the life of the process. A `result` ends its turn and not the reading.
- A `result` without a turn, a text or a message of ours is no turn, where its origin is a task that ended.
- A line with `parent_tool_use_id` belongs to the tool that started that agent. It never begins a turn, and may come before
  the tool's own line.
- What was written to a process that went is said again to the next one, unless it had read it.
- **A session is cut at a reply.** Between two turns that went on from each other that is the last reply of the first, and
  what a tool answered after it is lost to the session. If a session can't end so, both go, and the first is told again.
- Where no line tells that a message was read before the text that follows it, the text of one step is held back while a
  message waits.
- **It takes up the skills of a folder below as it reads a file there**, and one that is typed after that runs its hooks
  [unasked](../references/evidence/agents-at-parity.md#what-a-repository-has-it-run). Today a process has read nothing by the
  time it is told a message, so nobody has to be asked about them. In one that stays open, and a repository that isn't
  trusted, a message calls only what the session had as it was opened. Any other is told as words that nobody typed.
- An interruption spares the agents and workflows in the background only where the program was told, as it was started, that
  each can be stopped by itself (`perTaskStopAffordance` of `initialize`). Of commands its types say nothing.
- `--allow-dangerously-skip-permissions` makes the mode that asks for nothing reachable and does not start in it, so
  `set_permission_mode` can lead there at any time, as its maker's SDK documents it. In a terminal it also has plan mode ask
  for less, and by the documentation nowhere else. Where a program ends over the flag, as it may for an administrator or by
  an organization's rule, it is started without, and that mode is one `retune` can't reach. The answer to that request says
  which mode holds, and that is what the app shows.
- What was allowed for the rest of a thread is given to its session each time that is opened (phase 1 keeps it on the row),
  for the program forgets it as it ends. Codex can't be given its own again, and asks once more after it was closed.
- With an approved plan the app says which mode follows, since the documentation names none for a program without a terminal.
  Where a hook of the person's approves it and names none, the program goes on in *Ask*. The app then tells it of the mode
  that the thread was in before it planned, but for *Everything*: to that nobody said yes.
- `ENABLE_TOOL_SEARCH: 'false'` has every tool of every server in the context from the start. It is there because a session's
  first turn found no `ExitPlanMode`. Look again whether an open session needs it.

## Codex's half

Its app server says what every session does, so what changes is on this side: a session is listened to from `open`
(`thread/start`, `thread/resume`) to `close`, which interrupts what is under way, ends what runs in the background where it
can, and lets go of it (`thread/unsubscribe`). The server keeps it for a minute more, and then says `thread/closed`. A
session that is opened again before that, on something else, goes on in a copy, as today.

- A message in the middle is `turn/steer`, with a name of ours (`clientUserMessageId`). The item `userMessage` that carries
  the name says where it was read. It names the turn it is for (`expectedTurnId`), so one that comes as that ends is refused.
  It begins the next at once then, and the turn before it went on. None can be taken back, so that is not offered.
- It is part of the turn it was read in, so both turns of the app have one name. A cut between them drops that one, the
  first is left out of `SessionLeft.kept`, and is told again.
- Model, effort, speed, sandbox and reviewer go with each `turn/start`, so they hold by the next turn. A summary takes none
  of it, and is told before it (`thread/settings/update`). What a session takes only as it is opened is given to a copy, as
  today.
- More is in its protocol and marked as experimental: `turn/settings/update` for model, effort and reviewer within a turn,
  and `thread/backgroundTerminals/*`, which lists and ends what runs in the background and gives no output. Each is used
  where the installed version has it, and being without it costs that one thing.
- It keeps the history of a thread it starts in pages, and to be given all of one in an answer is deprecated. The app asks
  for none of it as it opens or copies one (`excludeTurns`). `/resume` and `/import` still read a whole thread (`thread/read`
  with `includeTurns`), which `thread/turns/list` is to take the place of.

This was read in its published source, at the releases 0.174.0 and 0.180.0.

## Recordings of the real programs

No test starts a real agent, and none is to. So what the fake programs of the tests (`tests/_support/fake-agents`) say the
real ones do is assumed, and an assumption can be wrong unseen. Two were, until December 2026. The fake Codex took
`thread/rollback`, and the real one not since 0.156.0 of September: the specs of a revert passed, and no revert of a Codex
thread worked. And its `exec` took an option that the real one refuses, so nothing was answered that the app asked Codex
beside a thread. With an open session there is more to assume.

`npm run record:agents` has the installed programs play cases, each in an empty folder and with a stand-in for its model on
this machine (`tests/_support/real-agents`). The cases are those that the fake programs pass (`providers.spec.ts` and the two
beside it), and the questions below (`questions.recording.ts`). The stand-in acts out the same scripts as the fakes do, and
a tap between the app and the program writes down every line that either says. Both makers document an address of one's own
for the model: `ANTHROPIC_BASE_URL`, and a provider with a `base_url` in Codex's configuration. So it costs nothing, needs no
account, and the model says what the case needs. Pull request 390 tried the real program this way too.

**What a case has the program do, a version may do without asking.** One case has it remove the home folder, to see that it
asks. So each program has a home, settings and sessions of its own (`HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`), in a folder
that is made for the case: where there is one already, nothing is started. No case has a program touch the root, or a path
outside that folder. On a Mac, where alone it runs, the system keeps Claude Code from reading what else is the person's,
writing anywhere else, and reaching another machine (`sandbox-exec`). Codex is started without that, for it has a sandbox of
its own for what it runs, and there can be no other inside. What either looks for elsewhere is refused by the stand-in, and
written down.

It is a script that somebody runs, and not a check: at the start of each phase that needs it, and for each new version that
is to be taken. What it keeps of a case is committed, in a folder by the agent and its version
(`tests/_support/recorded-agents`). Times and ids are the same in it whoever runs it and when, and a line is refused that
holds the name, the computer or a path of that person. All of it as it came stays beside the builds
(`.apack/tests/recordings`), which git ignores. Codex also writes down the protocol of the version it is
(`codex app-server generate-json-schema --experimental`), and that is kept too. Specs hold them. Every recorded turn is
played to the app, which has to hear in it what is there. And at the end of each spec that plays the fakes by `agentsAtWork`,
what those said, and what the app started them with and told them, has to be in a recording, in kind and in shape, or in what
Codex wrote down of its protocol, but for what needs an account. A spec that writes an agent's lines itself is not held so, and
neither is the end-to-end spec of the chat.

What the recordings of phase 1 and of the pickers showed is [written down](../references/evidence/agents-at-parity.md). What
the documentation leaves open for the later phases, and a recording has to show:

- *Phase 2*: the lines around an interruption, and what it leaves of the commands, agents and workflows in the background.
  Whether a timer fires. Whether a copy can be given its name beforehand. What an open session takes at rest.
- *Phase 3*: what says first that a message was read. What is said of one that was taken back. Whether a session can end at a
  call that has no answer.
- *Phase 4*: the order in which a no and the message before it are read. What an answer that allows something for good
  changes, and where.

What comes from an account can't be recorded so: the limits of a plan, what it may use, signing in. For those the
documentation stands until somebody has seen them.
[The decision](../references/adr/agents-by-their-own-protocol.md#decision) names what the app goes by though no recording
shows it.

The oldest version recorded is the oldest the app takes (`oldest` in each provider's `program.ts`). Each program says which
it is in its answer to `initialize` (`claude_code_version`, and Codex in its `userAgent`), before it is told anything else.
An older one is told nothing, and the app says how it is updated.

## Acceptance cases

Both agents, in `providers.spec.ts` and the specs of the runner, unless one is named.

Phase 2, a session that stays open:

1. Two messages, one after the other's answer. The second knows the first, and Claude Code answered both in one process.
2. Stop, then a message: the same process answers it, and a command and an agent it had left running still run.
3. Stop before the turn has begun: nothing of it is done, and the next message is answered.
4. Another model and effort hold by the next turn, without a new process. Another permission mode holds for the next tool, and
   with Codex for the next turn.
5. The process dies at rest: the next message is answered as if nothing had been. It dies in a turn: the turn fails with how
   it ended, and what waited goes next, once. A program that refuses the flag for *Everything* answers in every other mode.
6. A revert, a move to a worktree and a hand-over to a terminal each find nothing running on the session. With a command still
   running in it, each asks first, by the command's name.
7. A terminal that is opened after a revert has the conversation as the thread has it. What was said there is in the thread
   afterwards, once.
8. More sessions than may stay open: the one unused the longest is closed, and none that has work.
9. How full the conversation is shows after a turn, with no process started for it.
10. A command left in the background ends after the turn. The agent begins a turn over it, which the thread shows with no
    message above it, and a revert to a message that waited meanwhile leaves that turn. What an agent in the background asks
    can be answered after the turn has said its last word (Claude Code).
11. The app is quit while such a command runs, and asks first.

Phase 3, while it works:

12. A message sent between two tools is read before the next one, and hears nothing twice. The chat has it at that place,
    there is one diff at the end, and flows hear of one end. One that is sent as the turn ends is answered too, and no change
    is lost to a diff. A goal that was reached before it counts as reached.
13. Two messages wait. The second is taken back, and the agent never hears it (Claude Code).
14. A revert to a message that was read in the middle, and a fork just before it, leave the thread and the agent with the same
    conversation.

Phase 4, what it asks:

15. A message is typed while the agent waits to be allowed something. The tool does not run, and the agent goes on by what was
    typed. Typed under a plan, it has the plan changed, and nothing of it is carried out.

## What goes

`readWindow` and the reading of its text (`context.ts`), and the limit of one message that waits. The tour's stand-in
(`src/extensions/tour/be/stand-in.ts`) follows the contract like any agent.
