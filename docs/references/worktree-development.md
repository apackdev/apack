# Isolated development sessions

Use the current checkout by default. When requested, or when isolation is clearly needed (for example,
concurrent editing sessions), start a separate branch and worktree:

```sh
npm run session:new -- settings-help
```

The command creates `session/settings-help` at the current HEAD in a sibling
`<repository>-worktrees.noindex/settings-help` directory, runs `npm ci` and builds the pack and app there. The `.noindex`
suffix keeps Spotlight from indexing each fresh `node_modules`, which on macOS slowed a new worktree's runs severalfold
and held Electron's shutdown past Playwright's teardown deadline. An optional second argument
selects another base ref. Continue the agent or terminal session **in the printed directory**.
The command does not transfer uncommitted changes from the original checkout.
The packages of elmdb, apack-terminal and apack-git come from their releases as the lockfile names them, so a
session needs no sibling checkout. To work against one, run `npm run deps:local -- <repo> [path]` in the session.
If setup fails or is interrupted, the new checkout is retained. Retry the failed command there.

Each checkout owns its dependencies, build output and watcher processes.
Do not symlink `node_modules` to another checkout: workspace package links would resolve its source.
Worktrees live outside the main repository so missing build output cannot resolve through its parent.
What they share is which checks have passed ([cache layers](cache-layers.md)), and the machine: runs of the chain in
several worktrees divide its cores by themselves.

## One branch, one worktree

A branch is one ref, and the HEAD of every worktree on it points there. A `commit`, `reset` or `rebase` in one moves the
HEAD of the other and leaves its index and files where they were: that checkout then shows every file that differs
between the two commits as a staged change, which reads as a reversal nobody made. Git refuses `git checkout <branch>` for
a branch another worktree holds, and does not refuse `git checkout -B <branch> <start>`. Give each worktree a branch of its
own or detach it (`git checkout --detach`). [`worktree-refs.tree.spec.ts`](../../packages/internal-repo-checks/tests/worktree-refs.tree.spec.ts)
fails while two are on one branch, and names what to detach.

## App and driver isolation

In a linked worktree, `npm run dev`, `dev:inspect`, `dev:open`, `dev:drive`, `dev:eval`,
`dev:query`, `dev:state` and `db:*` default to the same stable `worktree-<hash>` profile.
The hash comes from the canonical checkout path. The CLI owns its profile directory, and secrets
use that profile's file vault. The main checkout continues to use the existing development profile.

The renderer's dev server, Chromium's debugging and the Node inspector take a loopback port that is free.
Drivers find the app through its profile's session record, rather than assuming a port.
Explicit `--profile`, `--fresh` or `APACK_USER_DATA_DIR` overrides take precedence.
Choosing the same override in two worktrees intentionally shares app storage.
Raw `apack` commands keep their existing defaults; use the repository scripts for checkout isolation.

## What every session shares

Sessions work side by side on one machine, beside the app its owner has open. What one of them does here reaches the
others and that app:

- **The stash.** A repository has one for all its worktrees, so `git stash pop` can take what another session put there.
  Commit on your own branch instead.
- **Processes.** Every session runs the same programs, and so does the open app: `pkill`, `killall` or a search by name
  ends theirs with yours. End a process by the pid you were given as you started it. If one is left running and you have
  no such pid, name it in your report and leave it.
- **The installed app.** On a Mac its data is in `~/Library/Application Support/apack` and its logs in
  `~/Library/Logs/apack`. Read and write neither, nor what the app left beside them under an earlier name. An app you
  start has a folder of its own: its worktree's profile, or the one `APACK_USER_DATA_DIR` names.
- **Everything, when a signal goes astray.** A mutation check runs the changed code, and `kill(-1, …)` is every process a
  user owns: one such run of the terminal's broker ended every application open on a developer's machine. Code that picks
  the process a signal goes to is checked by reading it, or in the
  [Linux test container](guides/docker-storage.md#the-linux-test-container).

## Validate the combined result

Commit the feature work, then from a clean target checkout:

```sh
npm run session:check -- session/settings-help session/lifecycle
```

This pins the current HEAD and each named branch to exact commits, creates a detached integration worktree, merges them
and installs its own dependencies. There it runs `npm run chain -- --all --cores 2`: every check, whatever has passed
before. Your source branches, files and staging index remain unchanged.

A merge conflict or failed check leaves the candidate available for inspection; remove it with
`git worktree remove` when you are done with it. A successful check prints the validated candidate commit,
copies the chain's evidence to `.apack/session-check/<commit>/` in the checkout that asked, and removes
the candidate, which is a whole install and a built app. Changed input refs or a changed candidate
fail the check; rerun before merging. This is a validation command, not a merge or publishing command.
Merge the tested inputs in the same order; advancing branches require another combined check.

## Cleanup

Stop each worktree's watchers before removing it. Remove a reviewed, clean worktree with
`git worktree remove <path>`. Its app profile stays, and `apack profiles` lists it: `apack profiles stop <name>` and
`apack profiles rm <name>` end and remove it when it is no longer needed.
