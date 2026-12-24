# Vouched shell marks

How a terminal's command records are kept from being forged by what is printed into the terminal. The
broker's half is specified in its own repository, in apack-terminal's
[design](https://github.com/spankyed/apack-terminal/blob/master/docs/architecture/design.md) and
[protocol](https://github.com/spankyed/apack-terminal/blob/master/docs/architecture/protocol.md) documents; this is the
app's half and the contract between the two.

## What it is for

A shell tells the terminal where its commands begin and end by printing marks the terminal reads and does
not draw. The broker keeps a record per command from them: the line, the directory, how it ended, and the
rows its output is on. Anything that prints can print a mark — a file shown with `cat`, a log line, a
network response — so a record built from any mark read is a claim by whatever is running in the pty.

That is tolerable while a person is the only reader. It is not once a flow or an agent hears that a command finished
(`commandFinished`, [`terminal.ts`](../../packages/sdk/src/services/terminal.ts)) and acts on "the build passed".

**It stops forged content, not hostile code.** A program running as the user in that shell can find the
key: the hook unsets the environment variable so a child does not inherit it, but the shell's starting
environment is readable by the same user on Linux (`/proc/<pid>/environ`). Never describe this as a
boundary against local programs.

## The rules

1. **One mode per session, fixed when it is spawned.** The terminal feature mints a key (16 random bytes, hex)
   for every shell it arranges a hook for, puts it in the shell's environment as `APACK_MARKS_KEY`, and
   passes it to the broker in the spawn (`marksKey`). That session is **keyed**: its command records, and
   its answer to "is a command running", come only from marks that carry the key. A session spawned
   without one — a terminal on a target, a shell with integration switched off, `cmd` — is **claimed**:
   every mark is believed, and everything it reports is typed as a claim.
2. **Three keyed marks, each numbered.** A prompt (one is about to be drawn), a start (a command is beginning, here is
   its line) and a finish (that command ended, here is its status and directory). A prompt and a start each take the
   next number. A finish has the number of the start it ends, and ends no other.
3. **Numbers only go up.** The key appears in the terminal's own output, so a captured log or a session's
   recording printed back would otherwise forge marks. A prompt or a start whose number is not past the last accepted
   one is refused.
4. **Free text is last**, so nothing a command line or a path holds can sit where the number or the key
   is read from. The line and the directory are percent-encoded, every control character included, so
   none can end the sequence it is carried in.
5. **An unvouched status never has the type of a status.** A record's `outcome` is one tagged value
   (`CommandOutcome`): `running`, `exited` with a code, `unknown` with why (`noStatus`, `superseded`,
   `sessionEnded`), or `claimed` with whatever status was claimed. `exited` is built only from a keyed
   finish. `commandSucceeded` answers `true` for `exited` with 0 and for nothing else.
6. **A refused mark is told to nobody.** So a hook that is out of step looks like a shell that marks nothing: none of its
   commands is heard of, and none is reported wrongly.

## The marks

```
ESC ] 633 ; V ; A ; <seq> ; <key> BEL
ESC ] 633 ; V ; S ; <seq> ; <key> ; <line> BEL
ESC ] 633 ; V ; F ; <seq> ; <key> ; <status> ; <cwd> BEL
```

The hooks ([`shell-integration.ts`](../../packages/default-setup/src/features/terminal/be/shell-integration.ts)) go on
printing the standard marks too, OSC 133: the terminal core tells the rows of a prompt from the others by them. In a
keyed session the broker takes nothing else from them, no record and no "idle". The directory of a keyed shell comes
from its finish alone, so a terminal follows a `cd` when that command has ended, and the hooks announce none (OSC 7).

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
| `cmd` | never: it has no hook language | — (the session is claimed) |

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
- **A record's `cwd`** is where the shell was when the command ended in a keyed session, which is what a
  keyed finish carries, and where it began in a claimed one.
- **No keyed shell has run on Windows**, neither here nor in the broker's CI. The PowerShell hook was run on Linux, and
  that before a prompt had a mark of its own; fish's was not run again since then either.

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
- fish and PowerShell run by hand in containers, and the built app driven with a forged finish:
  [evidence](../archive/references/evidence/terminal-view.md).
