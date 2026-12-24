# Vouched shell marks

How a terminal's command records are kept from being forged by what is printed into the terminal. This is the app's half
and the contract with [the broker](broker.md), which runs the shells and reads what they print; what an OSC is, and
which process does what, is said there. The broker's half is in its own repository:
[`marks.rs`](https://github.com/spankyed/apack-terminal/blob/6112b170809f2a5125297a8291d87152a69d61a1/crates/apack-core/src/marks.rs),
and what its
[design](https://github.com/spankyed/apack-terminal/blob/6112b170809f2a5125297a8291d87152a69d61a1/docs/architecture/design.md)
says of shell markers.

## What it is for

A shell tells the terminal where its commands begin and end by printing *marks*, sequences that the terminal reads and
does not draw. The broker keeps a record of each command from them: the line, the directory, how it ended, and the rows
its output is on. The app uses the records for this:

- **What a person sees of the commands.** The list "Commands" over a terminal says how each ended. From there its output
  is copied or hidden, and the command is run again. A strip left of the rows has a mark at each prompt, colored by how
  its command ended, and a key goes from one to the next.
- **Where the shell is.** The terminal is named for the folder a command ended in, unless a person has named it, and a
  restart begins there.
- **When to look again.** As a command finishes, Code reads files and Git again, and the broker forgets what a program
  of that command said it was in the middle of.

Anything that prints can print a mark: a file shown with `cat`, a log line, a network response. A record made from any
mark that is read is therefore a claim by whatever runs in the pty. It could show a build that failed as one that exited
with 0, or offer a line that nobody typed as a command to run again.

**It stops forged content, not hostile code.** A program running as the user in that shell can find the
key: the hook unsets the environment variable so a child does not inherit it, but the shell's starting
environment is readable by the same user on Linux (`/proc/<pid>/environ`). Never describe this as a
boundary against local programs.

## The rules

1. **One mode per session, fixed when it is spawned.** The terminal feature mints a key (16 random bytes, hex) for every
   shell it arranges a hook for, puts it in the shell's environment as `APACK_MARKS_KEY`, and passes it to the broker in
   the spawn (`marksKey`). That session is **keyed**: its command records, and its answer to "is a command running",
   come only from marks that carry the key. A session spawned without one — a terminal on a target, a shell with
   integration switched off, `cmd`, a shell the feature has no hook for — is **claimed**: every mark is believed, and
   everything it reports is typed as a claim.
2. **Three keyed marks, each numbered.** A prompt (one is about to be drawn), a start (a command is beginning, here is
   its line) and a finish (that command ended, here is its status and directory). A prompt and a start each take the
   next number. A finish has the number of the start it ends, and ends no other.
3. **Numbers only go up.** The key appears in the terminal's own output, so a captured log or a session's
   recording printed back would otherwise forge marks. A prompt or a start whose number is not past the last accepted
   one is refused.
4. **Free text is last**, so nothing a command line or a path holds can sit where the number or the key is read from. In
   the line and the directory a percent sign and each control character up to 0x1F, and DEL (0x7F), are percent-encoded,
   so none can end the sequence it is carried in. The control characters 0x80 to 0x9F go out as they are. They broke no
   mark when that was measured, on 2026-11-12 with version 1 of the broker; the case that would hold it [is still to be
   written](../plans/terminal-follow-ups.md).
5. **An unvouched status never has the type of a status.** A record's `outcome` is one tagged value (`CommandOutcome`):
   `running`, `exited` with a code, `unknown` with why (`noStatus`, `superseded`, `sessionEnded`), or `claimed` with
   whatever status was claimed. `exited` is built only from a keyed finish. The list of commands has "(unverified)"
   behind a claimed one. Nothing in the app acts on a command having succeeded; code that comes to takes `exited` with 0
   for it, and nothing else.
6. **A refused mark is told to nobody.** So a hook that is out of step looks like a shell that marks nothing: none of its
   commands is heard of, and none is reported wrongly.

## The marks

```
ESC ] 633 ; V ; A ; <seq> ; <key> BEL
ESC ] 633 ; V ; S ; <seq> ; <key> ; <line> BEL
ESC ] 633 ; V ; F ; <seq> ; <key> ; <status> ; <cwd> BEL
```

The hooks ([`shell-integration.ts`](../../packages/default-setup/src/features/terminal/be/shell-integration.ts)) go on
printing the standard marks too, OSC 133: the broker's core tells the rows of a prompt from the others by them. In a
keyed session the broker takes nothing else from them, no record and no "idle". The directory of a keyed shell comes
from its finish alone, so a terminal follows a `cd` when that command has ended, and the hooks announce none (OSC 7). A
record's `cwd` is therefore where the shell was when the command ended; in a claimed session it is where the command
began.

bash's and zsh's hooks print one thing more, once, before the user's own configuration is read: an empty title (`ESC ] 2
; BEL`). A shell that is started under a recording begins with the name the last program gave that terminal, and nothing
but the new shell can take it back. fish names the terminal itself at each prompt.

## What each shell does

| Shell | Start is printed | The line is |
|---|---|---|
| zsh | from `preexec`, for every line | the whole line |
| fish 3 and 4 | from its `fish_preexec` event | the whole line |
| PowerShell | from its wrapper around `PSConsoleHostReadLine`, which is what reads a line | the whole line |
| bash 4.4 and later | from `PS0`, for every line bash reads and runs | the whole line, from history, when history can vouch for it; empty otherwise |
| bash before 4.4 (macOS's `/bin/bash`) | from the `DEBUG` trap, before the line's first simple command | the whole line from history when it can vouch for it; the first simple command otherwise |
| `cmd` | never: a prompt string is all it can be given, which runs nothing as a command starts and can keep no key. It tells the folder and where the prompt is, as claims | — (the session is claimed, and has no records) |

Known limits, each stated where the hook is written:

- **bash, a line history did not keep.** A leading space under `ignorespace`, a `HISTIGNORE` match,
  history switched off — and, under `ignoreboth` (Debian's and Ubuntu's default), the last line entered
  again, which history cannot tell from a hidden one. The record, its number and its outcome are right;
  the line is empty on a bash with `PS0`.
- **bash before 4.4.** A line that is only a `( … )` is not marked, and one that begins with one is
  started when its first simple command outside it runs.
- **bash prints `PS0` to standard error**, so a shell whose standard error is not the terminal loses its
  starts.
- **PowerShell takes the key out of its environment after the user's profile has run**, so a program
  the profile starts inherits it. bash, zsh and fish take it out before the user's configuration is read.
- **The app has run no keyed shell on Windows.** The PowerShell hook itself ran there on 2026-11-12, in Windows
  PowerShell 5.1 and typed at in a session of a real broker
  ([evidence](../archive/references/evidence/terminal-view.md#windows-over-ssh-to-the-development-vm)). That was before
  a prompt had a mark of its own, and neither it nor fish's hook has run since.

## Where it is proven

- The broker's suite: its rules in
  `crates/apack-core/src/session_tests.rs` and in the simulation beside it (`crates/apack-sim`), a fuzz target of their
  own (`v2_marks`), and a case against the real binary.
- [`shell-marks.spec.ts`](../../packages/default-setup/tests/features/terminal/be/shell-marks.spec.ts) runs the shells
  that are installed, bash and zsh where it was written, for real: every keyed mark carries the key and the next number,
  a command's child has no key in its environment, and the fields are where the grammar says for a line holding `;`, the
  mark's own text, or control characters.
- [`vouches-for-its-marks.spec.ts`](../../packages/default-setup/tests/features/terminal/be/vouches-for-its-marks.spec.ts):
  the terminal feature mints a key where it arranges a hook and none where it does not.
- By hand, in November 2026: fish and PowerShell in containers, PowerShell on Windows, and the built app driven with a
  forged finish ([evidence](../archive/references/evidence/terminal-view.md)).
