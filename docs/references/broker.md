# The terminal broker

The shell in a terminal is run by the *broker*: `apack-terminal`, a Rust program that is a process of its own beside the
app's. A pack asks `services.terminal` for a session; nothing in a pack, and nothing in the backend, holds a pty.

The broker lives in its own repository, [apackdev/apack-terminal](https://github.com/apackdev/apack-terminal), whose CI
attaches each commit's packages to a release: `@apackdev/terminal` (where the binary is: `brokerBinary()`), one platform
package per target holding the binary and its notices, and `@apackdev/terminal-view` (the protocol's client, and what
draws a terminal). The root's `overrides` name the release (`npm run deps:pin -- apack-terminal <commit>`), and npm
installs the platform package this machine runs, whose binary `brokerBinary()` answers, with ConPTY beside it on
Windows. npm skips an optional dependency it fails to fetch and says nothing, so the install and the chain ask whether
it is there and refuse without it, naming the package
([`broker-installed.mjs`](../../scripts/lib/broker-installed.mjs)). `APACK_TERMINAL_BINARY` runs a build of your own.

A local checkout (`npm run deps:local -- apack-terminal [path]`) has no platform package, which a release is what packs. So
name its broker as well: build it there with `cargo build --release`, and the view with `npm --prefix view run build`, then
run the app and its checks with `APACK_TERMINAL_BINARY` set to the path the command prints. The chain and `npm run spec`
refuse to start while no broker is named, since a spec that needs one would be skipped.

What is linked here of that repository is linked at the commit that the `overrides` name, and so in [vouched
marks](vouched-shell-marks.md): `npm run deps:pin` names the documents to change when it takes another commit.

## Who holds what

| Process | How long it lives | What it holds of a terminal |
|---|---|---|
| the **broker**, one for each data dir | for as long as anybody is connected to it or a session runs in it | the pty, the processes under it, the screen with the lines above it, and the recording |
| **main**, Electron's main process | as long as the app | the *lease* that keeps the sessions running, and the broker's end of what each window draws from |
| the **backend** (*the API* in many comments of the code) | it may end and start again while the app runs | the terminal: its row and its state. It opens and ends sessions, and hears what happens in them |
| a **window** | until it is closed or reloaded | the rows it was sent, how far it is scrolled and what is selected in it |

Main and the backend speak to the broker with the same code, which is the host's:
[`connection.ts`](../../packages/host/src/broker/connection.ts), with the service that packs ask on top of it
([`terminal.ts`](../../packages/host/src/services/terminal.ts)). Whichever of them needs a broker first starts it.

Three names for what every terminal has to do with:

- **VT** is the language of escape sequences that programs write to a terminal. What makes a screen of them is the
  broker's *core*, `libghostty-vt`, which comes from the terminal Ghostty.
- An **OSC** is a sequence that tells the terminal something in place of drawing, and its number says what: OSC 7501 is
  what a program is doing.
- **ConPTY** is what Windows has for a pty. A console host stands between the program and the broker there: it reads
  what the program writes and passes on what it makes of it, so a session can differ from one on macOS or Linux.

## A session and a terminal

A **session** is the broker's: one shell, with [its processes and its screen](#what-the-broker-owns). It has an id of
its own, and is over when its shell is.

A **terminal** is the app's: a row, and a state in the backend
([`terminal.ts`](../../packages/default-setup/src/features/terminal/be/terminal.ts)) until it is closed. It has one
session at a time and outlasts it:

| What happens | What becomes of the terminal |
|---|---|
| Its shell exits with 0 | It is closed: its row says so, and its recording is removed |
| Its shell ends in any other way | It stays, with what was on its screen, until a person restarts it or closes it |
| A person restarts it | The shell that still runs is ended, and a new session begins, under what its recording holds if it has one |
| The backend starts, and terminals are restored | It goes on with the session it had, if that still runs, and gets a new one otherwise. One on a target waits for a person |
| A backup is restored | One that is open goes on, and has its row again. Those that only the backup has come back as at a start |

"Terminals are restored" is the setting "Restore terminals on startup". With it off, the terminals of an earlier run are
not brought back.

## Why it is a separate process

Three things, stated precisely because a fourth is routinely offered and is not one of them:

- **Native process-tree ownership.** Job Objects are the mechanism on Windows and no JS binding supplies
  them. This is what a terminal needs to kill the tree a command left behind.
- **A lifetime that is not the backend's.** An addon in the backend dies with it. A broker does not, which is what makes
  a session surviving a reload or a restart possible at all.
- **ABI independence.** A standalone binary does not care about Electron's Node, which removes the last
  native module needing an `electron-rebuild`.

**Not** off-loop VT parsing: `worker_threads` already keeps compiler work off a loop in this repo, so that is a benefit
of leaving the backend's process rather than a reason to choose a language.

## What the broker owns

A session is a pty, the tree of processes under it, and its screen: the cells, the cursor, the lines above, the modes
the program set. **A session nobody draws still has all of it**, so nothing about a terminal depends on a window being
there.

**The broker is the only thing that interprets a program's bytes.** A window draws a terminal and interprets nothing: it
is sent the rows that changed, as characters with their styles, and paints them. There is one copy of the screen, so
there is nothing for two copies to disagree about: the cursor a program is told about is the cursor that is drawn, and a
question a program asks its terminal is answered once, by the broker, however many windows show it.

**A terminal answers what a program asks it, and the broker is what answers.** ConPTY's first act is a cursor-position
request (`ESC [ 6 n`), and it waits for the reply before it initializes: on Windows a session nobody answers never
starts. A POSIX pty asks nothing, so only Windows shows a mistake here.

**What a program hears of the window it is in.** A window that shows a session tells the broker how much room it has and
how large a cell is, in pixels, so a program that asks for its size hears the window's. The colors it isn't told: a
program that asks for the text's, the ground's or the cursor's hears nothing (OSC 10, 11 and 12), one that asks for a
numbered one (OSC 4) hears what the broker's core has for it and not what the theme has, and one that goes by
`COLORFGBG` is told by it whether the ground was light or dark when its shell started. The host adds that to every
session it opens ([`terminal.ts`](../../packages/host/src/services/terminal.ts)): it goes by the app's setting
Appearance and, where that follows the computer, by the theme that main last told the backend.

**Pictures are sent, never named.** A program may send one as raw pixels or as a PNG. The protocol can also let a
program name a file for the broker to read, which the host asks for in no session: a terminal reads what its screen is
written with, whoever wrote it, so a file shown with `cat` or the far end of an `ssh` could have this machine open a
path of its choosing.

**A cursor a program has hidden is still told where it is.** A program that draws its own cursor hides the
terminal's and moves it to where typing goes; the window puts its input there, so an input method composes
beside what is being typed.

**A shell's exit is waited for, not inferred from its output ending.** A POSIX pty gives EOF on the master
when the last slave closes; a ConPTY does not, because the broker still holds the pseudoconsole. The exit is
the one signal both platforms give, and waiting on it still polls nothing. A session whose shell has gone is
forgotten as its exit is reported, so a later write is refused by code rather than reaching a dead handle.

## How a window draws a terminal

A window has **a connection to the broker of its own**. A sandboxed window can open no socket, so main opens it and
joins it to a port of the window's ([`terminal-views.ts`](../../packages/main/src/modules/terminal-views.ts)). A pack is
handed the stream by `terminalViews()` (`@apackdev/sdk/fe`). The backend is not on this path.

**A window can look at a session and type at it, and nothing else.** One protocol serves that and starting, ending and
listing sessions, so main reads what comes from the window, message by message, passes on what a view sends, and ends
the connection at anything else ([`view.ts`](../../packages/host/src/broker/view.ts)). Nor does a window learn the
broker's key: main proves itself to the broker, has the broker prove itself, and answers the window's greeting in its
place.

- **A frame is what changed since the last one that view was sent**, and a view is sent no more of them than it has
  given credit for by drawing. One that stops drawing (hidden, busy, gone) is soon sent nothing and costs nothing, and a
  fast program is drawn at the rate the window paints, not at the rate it prints.
- **Lines are numbered absolutely.** History is fetched by line when a view scrolls to it, so a window
  holds the rows it has been shown and nothing else, and a hundred thousand lines of history cost a window
  nothing until it looks.
- **Input is encoded by the broker.** A view sends the key, the pointer event or the paste as it happened, and the
  broker's core turns it into bytes by the modes the program actually set. A paste that could run a command is refused
  until the person has seen it, and one of more than 1 MiB, which is all a message carries of text, is refused whole.
- **Selection, search and links are asked of the broker** — the word at a cell, the text of a range, where
  a string appears — because the core's rules for them are the ones every other terminal built on it has.
- **What a program does that is not on its screen is an event**, which the backend hears on a connection of its own: a
  title, a bell, a clipboard write, a notification, progress, what it says it is doing, and each command the shell
  marks. The pack's shell integration arranges for zsh, bash, fish and PowerShell to mark them, around whatever prompt
  hooks the user's own configuration has, and to sign the marks ([vouched marks](vouched-shell-marks.md)). A clipboard
  write reaches the clipboard only while the setting that allows it is on.
- **What a program says it is doing is kept by the broker** (OSC 7501, the
  [Program Status Protocol](https://www.superlogical.com/rex/docs/build/program-status)): idle, working,
  done, blocked on the person with what it needs (permission, a question, a sign-in), or failed. Codex
  reports unasked; Claude Code asks whether the terminal reads the protocol first, and the broker answers.
  - **The broker is the only place the records' rules are written** (`crates/apack-core/src/status.rs` in its
    repository): a report replaces its record, a clear takes a subtree, at most 256 are held, and a program's command or
    session ending takes what it was in the middle of and keeps what it finished or failed at. Whoever attaches is sent
    every record as it stands, and from then on each that changes or goes.
  - **A record is a claim, checked against the program in front.** Anything in a terminal can write one — a file printed
    there can say an agent is asking for permission — so each carries `confirmed`: `matched` when the foreground process
    was the program it names, `mismatched` when it was another, and `unknown` where there was nothing to compare, which
    is every record on Windows. The broker says `unknown` too while it is still looking, so the host waits up to a
    second for its answer before it tells anybody of a record. A mismatched record is drawn faint on its tab, is not
    listed as something that needs the person, and tells no flow.
  - **Nothing is done for the program.** The most urgent record is on the terminal's tab. What waits for the
    person, and what finished or failed without their having looked, is in the app's one list of what needs
    them ([`attention.ts`](../../packages/default-setup/src/features/terminal/be/attention.ts)). The
    repository is checked when a record leaves `working`, and the flow event `terminal.status` with
    `{ terminalId, id, app, state, kind, previous }` is fired for each state a record enters. Nobody types an
    answer for the person.
  - **What the person has seen is the app's to know.** The terminal's row keeps the session and the count
    its latest record had when they last looked (`ProgramStatusRecord.changed`), and a record past that is
    unseen. Looking is the terminal on screen in a focused window.
  - **A recording replayed reports nothing**, and a terminal started again has no records until its new
    shell's programs report.
- **The colors a program changes are the frame's.** A program that redefines the palette or the default
  colors (OSC 4, 10, 11, 12) or turns on reverse video is drawn that way: a frame says which colors
  the program has set, and the view lays them over its theme.
- **A connection that ends is made again once.** A session does not end because a window's socket did, so the window
  draws its terminals again over a new connection. Where that one ends too, or where none was ever answered, a line over
  the terminal says so and has "Try again" on it. The window also tries again by itself when the terminal is shown the
  next time, and when the backend has something new to say of it.

## What outlasts a shell

- **A recording.** A session opened with `record` writes down what its program printed, in a folder of its own: segments
  of a few megabytes, each of which begins with the screen written out whole, and the pictures it showed. A recording
  holds 32 MiB at most, and its oldest segment goes when it is full. A session opened with `restore` begins with the
  screen and the lines above it that the recording ends with, which is how a terminal comes back after its shell is
  replaced or the app restarts. `rewind` opens a recording as a session with no process, which a window draws like any
  other and seeks through by the clock. The pack has a terminal recorded only while terminals are restored, and only on
  this machine: into the app's data directory, in a folder only the user can read, which goes when the terminal is
  closed. What else lies there at a start and belongs to no terminal's row is removed then, once the rows were read.
- **The name the last program gave the terminal**, which is in the recording too. A restored session begins with it, and
  nothing tells whose it is. The app shows it nowhere: it calls a terminal after its folder, or as the person named it.
  A pack that opens sessions of its own hears it as their `title`, and the old one until a program gives another.
- **The shell itself, where asked.** `keep` marks a session to outlive the app's hold on the broker. The broker then
  stays for as long as it has one, and the next start finds it by the id on its terminal's row and takes it up again. A
  terminal's mark is its shell's: the shell that replaces a kept one is kept too. A kept shell that no terminal takes up
  at a start — its row was closed, the data was replaced, restoring was turned off — is ended then, since nothing could
  reach it again; and keeping is refused while terminals are not restored, for the same reason.

## A terminal somewhere else

`apack-terminal proxy` is a process's stdin and stdout as a connection to a broker, starting one if there is none. Run
under `ssh host` or `docker exec -i`, it is a connection to a broker on another machine or in a container, and has to
speak the version this app does: apack-terminal 0.2.0 or a later one with the same protocol. With no socket named it
uses the user's own (`$XDG_RUNTIME_DIR/apack-terminal/broker.sock`, or `~/.apack-terminal/broker.sock`), which is what a
target's command usually wants: a broker refuses a socket in a directory other users can write to, `/tmp` among them.

The app puts **a socket of its own in front of such a command** (`@apackdev/host`'s `broker/relay.ts`):
each connection to it is one run of the command. So the app's client and a window's own connection reach
a remote broker exactly as they reach the local one, and a remote terminal needs no second client and no
second protocol. `services.terminal.at({ command })` is the same service for that broker; a session says
which broker it is on (`TerminalSession.target`), and a window asks for its stream by that. A window can
be pointed only at a socket the app made for a target.

Targets are named in Settings → Terminal, and a terminal on one is opened from the panel's menu. Nothing of this
machine's is asked of the far side — no shell, directory, startup file or recording — so a terminal on a target has no
command marks unless its own shell emits them, and is not recorded. The broker's binary has to be installed there;
nothing puts it there.

**Starting the app does not reach a target.** A target's command is a setting and a terminal is a row,
and both are data a backup import writes, so a terminal on a target comes back listed as *not connected*
and its command runs when a person starts it again. Starting it asks the target for the shell it had
there first — a shell on another machine does not end because this app lost its way to it — and starts
one only when the target says that shell is gone. Closing a terminal that was never reached this run
reaches the target to end the shell it left. A target that cannot be reached is tried every time it is
asked for: unlike the app's own broker, whose failures are its binary's and are counted against it,
what keeps a target away is a network or a container, which comes back on its own. Its greeting is a
network wait and is bounded as one, and a command that neither answers nor exits is reported with how
long it ran and what it wrote to stderr.

## The protocol

Length-prefixed binary frames, the same for whoever connects: a pack's session, a window and a tool. The broker's half
is `crates/apack-proto` in its repository, and the other is
the client of `@apackdev/terminal-view`, which the host runs in Node
([`connection.ts`](../../packages/host/src/broker/connection.ts)) and the package's own view in a window. Both come with
one release, the one the overrides name, and there is no third copy of any of it here.

**Its number is part of the socket's name.** A broker goes on for as long as a session does that it was asked to keep,
through an update of the app too, and one that speaks another version could be neither used nor replaced at its address.
Under a name of its own it is never met: the new app starts its own, and the old one ends with what it keeps. A broker of
another build, which a local checkout (`deps:local`) or `APACK_TERMINAL_BINARY` can name, refuses the greeting where its
number differs. The number stays 1 until a release has users, so until then two builds whose protocols differ do meet:
end the terminals that the older one keeps before you run the other.

## What bounds a program that prints without end

**Nothing keeps what nobody takes.** A view's frames wait for its credit, and what a program printed meanwhile is on the
screen the next frame is made from. A session whose events or frames can't leave fast enough is read no further: its
pty's own buffer fills, and the program blocks on its write. Bells, notifications and clipboard writes are passed on up
to 32 of a kind in a second. The host asks for no session's raw output, so none of it passes through the backend.

**One session's flood is not another's.** Each turn of the broker reads so much of a session and parses it for so long,
and then goes on to the next
([design](https://github.com/apackdev/apack-terminal/blob/635325d41237c383ef2ba3a03aa906118ec34e00/docs/architecture/design.md)).

## What a pack can ask

A session is written to, given a cursor default, kept, and ended with everything it started
([`terminal.ts`](../../packages/sdk/src/services/terminal.ts)). The protocol has more that the host offers to nobody,
since nothing in the app needs it: signaling one process of a session, its raw output, waiting for a text on its screen.
A pack that comes to need one asks for it to be offered there. **It never opens a pty of its own**, which would put a
native module that has to be built for Electron's Node back into the backend.

A shell inherits the environment of the broker, which is the app's without what is the app's own
(`withoutAppProcessEnv`), and `env` adds to it.

## The socket

**A name, and its spelling differs by platform.** On POSIX it is a Unix socket in a 0700 directory under the
system temporary directory, named for a hash of the data dir — one broker per data dir. It is not in the data
dir, and the reason is a hard limit: `sockaddr_un.sun_path` holds 104 bytes on macOS, and a data dir under a
long home directory, a synced folder or a long profile name is longer than that. A path that still does not
fit is refused naming the limit.

On Windows it is a named pipe, `\\.\pipe\apack-terminal-<hash>-<protocol>`, because the transport refuses a
filesystem path there outright. The hash is the same one and does the same job: a pipe name is one flat
namespace for the machine, so it is what keeps one app's broker apart from another's.

**One broker to a socket.** A broker holds its address for its life, and one that finds it held exits saying so (status
3) rather than taking it from a broker whose sessions would then be unreachable. Whoever started that one reads the exit
as a broker to connect to, and any other as the reason the broker gave on stderr. A broker says nothing when it begins
to listen, so whoever started it looks for it, for ten seconds at most. It refuses a socket whose directory is not the
user's own or that others can write to, and ends when nothing has connected shortly after it started.

**Both sides prove that they are this app's**, with a key that lies in the data dir and that the broker is given in its
environment (`APACK_TERMINAL_AUTH_KEY`), which it takes out before any shell starts. An address says where a connection
went and not to whom, and what isn't the app's broker would be sent every key typed.

**A 0700 directory is the POSIX half of who may connect, and a pipe has no such answer.** The default descriptor a
Windows pipe gets grants read access to Everyone, so the broker creates its listener with one of its own — the starting
account and `SYSTEM`, in a protected DACL — and refuses to listen rather than fall back if it cannot be built. The
broker owns that decision and has read it back off a live pipe:
[`docs/architecture/windows-pipe-access.md`](https://github.com/apackdev/apack-terminal/blob/635325d41237c383ef2ba3a03aa906118ec34e00/docs/architecture/windows-pipe-access.md)
in its repository.

## Owning a process tree

A session is ended in one of two ways, and they reach differently far. On macOS and Linux:

| | A person closes or restarts the terminal | The app quits |
|---|---|---|
| What the broker hears | a `Kill`, which is what `terminate()` sends | that the last lease is gone, and nobody asked to keep the session |
| Who is sent SIGHUP | every process of the tree, one that began a session of its own (`setsid`) too | every process that is still in the shell's own session |
| What is there two seconds later | is killed, whatever it is | goes on, but for the shell and its process group: they are killed if the shell has not ended |
| So what may outlive it | nothing the broker can trace | a job that ignores the hang-up (`nohup`), and one in a session of its own |

`terminate()` is answered once the session is over, and not when the order was given. A job let go of with `disown` is
hung up like any other. What can't be traced is a process in a session of its own whose parent has ended.

A shell that exits by itself ends its session, and nothing is signaled: what it left running goes on, as in any
terminal.

Windows has no equivalent of a signal. There every process of a session is in a Job Object with
`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, so the kill *is* the close: the system ends all of them at once when the job's
last handle goes, whether the terminal was closed, the app quit or the broker crashed, and nothing outlives it.

## Who holds a session, and what a broker's death costs

**A session outlives the connection that opened it, and ends with the app.** Connections take *leases*, and the sessions
that nobody asked to keep end with the last one. Main holds one for as long as it runs, because it is the only process
whose lifetime is the app's: a descriptor closes on process death however the process died, so a crash or a kill ends
the shells exactly as a clean quit does, and there is no path that has to remember to. With no lease held a broker ends
its sessions when its last client leaves, which is what stops a dev run or a test leaving a shell behind.

A backend that starts again takes a surviving session up by its id (`adopt`) and reads what it missed from the broker's
own screen, rather than from anything a window kept.

**When the broker dies, every session dies with it, and the backend is told so.** A pty dies with the process that owns
it, so the connection closing is the news: the host's client reports every session it held as exited without a status —
the shape a single shell's death already arrives in — and the terminals stay, with what was on their screens. The
service then forgets that broker, so the next session starts a fresh one through the lazy start; there is no supervisor
beside it. A start that keeps failing is tried three times against one binary and then refused with what the broker
itself said, and rebuilding the binary is what earns a fresh budget.

A backend that stops on purpose is the opposite case, and is recorded rather than inferred, so quitting the app draws no
crash notice in any of its terminals.

## What submits a line

A line that the app types for a person, a script's command for one, ends in what the Enter key sends. A Windows console
is the exception, which was measured (`submitFor`,
[`known-shells.ts`](../../packages/default-setup/src/features/terminal/be/known-shells.ts)):

| Shell | A line ends in |
|---|---|
| any on macOS and Linux, and any on a target | `\r` |
| PowerShell on Windows | `\r`. After `\r\n` it waits for more: it shows `>>`, and the line never runs |
| any other on Windows, `cmd` for one | `\r\n`. `\n` is echoed and never runs, and `\r` alone does not get that far |

A `\n` is Ctrl+J to a line editor. Most run the line then too, but not for a person who gave that key another meaning.
On macOS zsh, bash 3.2, `sh`, dash and ksh run a line that ends in `\r` (tried through the broker, 2026-12-24). Nobody has
tried fish, PowerShell or a Linux machine. A line that is typed before a new shell reads for itself is no better off than
one a person types that early: the terminal makes a `\n` of its `\r`.

A window cannot know which shell is on the other end, so the backend says it with each terminal (`TerminalInfo.submit`).
Nothing tells what runs on a target, whose lines end in `\r` for that reason. A `cmd` there wouldn't run them.

## What is not there yet

- **The app on Windows.** The broker's own suite passes there on its CI, with the pipe, the job objects and the bundled
  ConPTY. The app itself ran there once, on 2026-11-08, from source and with the broker before this one
  ([evidence](../archive/references/evidence/terminal-ownership.md#the-app-on-windows-end-to-end--2026-11-08)). No run
  of it with this one is on record, so nobody has seen a window draw a terminal there since, nor ever one on a target.
  A case of that suite says of ConPTY that it takes pictures and what a program says it is doing (OSC 7501) out before
  the broker sees them, so neither is to be expected there. See the [Windows development VM
  guide](guides/windows-development-vm.md).
- **What a remote terminal lacks.** No command marks unless its own shell emits them, no recording and so
  no looking back, and a path a program prints there is not a link: it names a file on another machine.
- **Pictures that move.** Nothing plays an animation: a frame stays until the program asks for another.
- **The hooks of shells that aren't installed.** `shell-marks.spec.ts` runs the hooks of the shells it finds and skips
  the others: on the Mac where it was written it finds bash 3.2 and zsh. The others ran by hand, in November 2026
  ([evidence](../archive/references/evidence/terminal-view.md)): bash 4.4 to 5.2, fish and PowerShell 7 in Linux
  containers, and Windows PowerShell 5.1 on Windows, in a session of a real broker. The prompt has had a mark of its own
  since then (`A`, [vouched marks](vouched-shell-marks.md#the-marks)), and with that one none of them has run. The suite
  holds fish's and PowerShell's hooks to their text.
