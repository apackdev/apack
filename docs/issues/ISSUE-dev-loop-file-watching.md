# Dev-loop file watching on macOS: state, evidence and the open path

A handoff. It holds what is proven, what is merged or open, the code involved, and a plan that the user rejected,
with the reasons it is weak. The next owner should propose a better path, not continue that plan.

**On 2026-12-23** a save reaches the pack's watcher and both dev servers though file events stall: each has a watch on
every file it builds from or has served. A new file waits for its event everywhere ([open items](#open-items)). Linux has no
such stall, but the dev servers and the pack's watcher lost files there in ways of their own
([what was seen](#on-linux)), which are repaired as well.

## The problem

Under `npm run dev`, a saved source file has to reach a rebuild and then the running app. On macOS some saves never
did, or arrived minutes or hours late. The author then looked at code older than what they had saved, and nothing said so.

Two causes were found.

1. **The pack watcher dropped events itself. Fixed in #342.** libuv serves every directory `fs.watch` in a process
   from one FSEvents stream. Opening or closing any directory watch rebuilds that stream "SinceNow", which discards
   undelivered events. The watcher replaced about 27 watches on every pass.
2. **FSEvents itself stalls, for every process at once, and raises no drop flag. Partly addressed by #408.** During one
   stall, `fseventsd` ran at 109% CPU.

## Evidence

All of it is in `docs/archive/references/evidence/dev-loop-freshness-2026-11-04.md`. Its last three sections are the
ones that matter here.

**A 12.2-hour recorder** made a save every 30 s, 1,439 saves in all, and watched them through three routes at once:

| Route | Late or missing, load <10 | Load 10–25 | Load 25+ | Slowest delivered |
|---|---|---|---|---|
| FSEvents, `fs.watch` on a directory | 12 of 479 | 107 of 561 | 174 of 399 | 20,983 s |
| FSEvents, `fsevents` package (chokidar 3, Vite) | 41 of 479 | 149 of 561 | 200 of 399 | 20,984 s |
| kqueue, `fs.watch` on one file | 0 | 0 | 0 | 0.12 s |

- 249 saves never arrived through either FSEvents route, and no `MustScanSubDirs` or drop flag was raised.
- So a library that rescans when it sees a drop flag would not have caught them. Watchman and `@parcel/watcher` both use
  FSEvents on macOS. This is the strongest single fact here.
- The recorder and its report are not in the repo. They were in a session scratchpad and are gone.

**What libuv does on macOS:**
- `fs.watch` on a file uses kqueue. `fs.watch` on a directory, recursive or not, uses FSEvents.
- Node offers no kqueue watch on a directory.

**How kqueue file watches behave, from probes:**
- **Arming:** a watch is armed only when the event loop next polls, both after it opens and after each event.
  - A save made in the same turn as the open is missed: 0 of 50 caught.
  - With one turn through the poll phase in between, 50 of 50 in-place saves and 50 of 50 replacing saves were caught, twice.
- **Replaced files:** a save that replaces the file (write a new file, rename it over the old) leaves the watch on the old inode. The watch has to be reopened on the new file.
- **Replace during a blocked turn:** if a save replaces or deletes a file while the process is blocked, and a `hold` in that same turn closes the old watch, the old watch's event is never delivered. A probe missed 20 of 20. #408 fixes this; see below.
- **Cost:** 1,200 file watches open in 36–38 ms and close in 5–6 ms. The in-process fd limit is 1,048,576, though `launchctl`'s soft limit reads 256.
- **No effect on FSEvents:** opening and closing file watches does not disturb the FSEvents stream. A directory watch beside them lost 0 of 300 saves.

**Soak, `npm run soak:watch`:** each round edits one file to start a pass, then edits a probe at a random moment within it.
- **After #342** (corrected witness): 35 of 40 picked up. All 5 misses were FSEvents never delivering, not the watcher dropping.
- **#408, normal mode,** at load 30–147: 40 of 40 picked up. FSEvents happened not to stall.
- **#408, `--files-only`** (no directory watches), at load 107–237: 40 of 40 picked up, 20 of them replacing saves.
  - This run used `npm run stress -- --busy 10`. The median round took 15 s and the slowest 48 s.
  - The bystander's `fs.watch` saw every save within 125 ms, and a chokidar 3 witness set up like Vite's within 713 ms.
  - FSEvents never stalled in any soak run, so no soak has shown a rescue by kqueue directly. The rescue rests on the recorder.

**What Vite's own two options are worth** (`useFsEvents: false, usePolling: false`), measured on 2026-12-23 with the
renderer's dev server alone, all 717 modules of the window and of the shipped pack loaded (darwin arm64, Node 24.16.0):

| | `fs.watch` on files | On folders | Files open in the process |
|---|---|---|---|
| Vite as it comes (FSEvents) | 0 | 0 | 30 |
| With the two options | 1,468 | 37 | 1,501 |
| With a watch on each file served (what there is now) | 1,488 | 0 | 1,518 |

The last row was counted later the same day, when the window and the pack had grown to 1,204 modules.

- **The number is no obstacle.** Node raises its own limit to 1,048,576 open files. macOS gives a process 122,880 and all of
  them together 245,760, of which 9,933 were in use.
- **The options lose a file that a save replaces**, as git, agents and some editors save. chokidar 3 opens its watch on the
  new file on Linux alone (`_handleFile`), so on macOS it goes on watching the one that is gone.
- **How the two ways hold under saves**, at load 250 to 310. A round is a burst of one to five saves that write over the file,
  replace it, or delete it and write it anew, then one save more. A file inside the server's root and one outside it, as
  every package and the shipped pack are, take turns.

  | | Old text served after a burst | The save after it lost |
  |---|---|---|
  | The two options, no folder event arriving | 24 of 24 | 24 of 24 |
  | The two options, folder events arriving, file outside the root | 12 of 12 | 12 of 12 |
  | The two options, folder events arriving, file inside the root | 1 of 12 | 0 of 12 |
  | A watch on each file served, folder events arriving or not | 0 of 144 | 0 of 144, and the window told once of each |

### On Linux

**A dev server lost a file that a save deleted and wrote anew**, as git saves. Seen on GitHub's `ubuntu-24.04` with Node 24.22.2
(2026-12-23, `pack-build.yml` at `9399e14e25`), where Vite's own watcher was all there was. Five saves went to a file inside
the server's root and to one outside it, as every package and the shipped pack are: written over, replaced, replaced, deleted
and written anew, written over. The window was told of all ten but the last. On Windows it was told of all ten.

- **Why, as chokidar 3 reads** (`_handleFile`; not seen at work): outside the root it watches the file and not its folder. That
  watch ends with the file. chokidar opens another when the new file has another inode number, and ext4 often gives a deleted
  file's number to the next one made. The new file then looks like the old, and nothing watches it.
- **A folder's watch has no such end.** inotify reports whatever happens to an entry of a watched folder, by its name. So on
  Linux both dev servers now watch the folder of every file they served, by the same plugin. The files that the window and the
  shipped pack load are in about 240 folders.
- **A file that is gone:** chokidar doesn't tell of a deletion either once it has lost the file (seen the same day at
  `73625e1d9b`), so the plugin tells the window at once, on both systems. A save that deletes a file and writes it anew is
  told as two if the plugin looks in between. On macOS nothing reports the new file then while file events stall: the window,
  told that the old one is gone, asks for it again, and that has it looked at. If the file isn't back by then, neither it nor
  a later save of it is noticed until the window asks once more, as it does when the page is loaded again. Seen with a file
  that was away for 200 ms, in all of six tries, and in none of six while folder events arrived.

**The pack's watcher lost a file that a save replaced, with a Node before 24.22.** Linux has no watch over a tree, so Node makes
one: until 24.22 out of a watch on every file and folder. It opens none on the file that replaces another, and says nothing
about a known file when the folder's own watch reports it (`lib/internal/fs/recursive_watch.js`, v24.16.0). So the replacing
save is reported and none after it, until something else asks for a pass. Seen with that code run on macOS: of six saves of one
file, the second of which replaced it, the first two were reported. From 24.22 on Node goes by its folder watches there. The
repository asks for Node 24.12 or later, so on Linux the watcher holds the folder of each file it knows as well.

## Merged work

| PR | What | State |
|---|---|---|
| #338 | ears API watch | merged |
| #340 | dev-loop freshness: package builds, early cutoff | merged `3df2840a2b` |
| #342 | `createInputSubscriptions` keeps watches open; one recheck pass when the held set moves | merged `0c9207dbc7` |
| #345 | `npm run soak:watch`, and a macOS native case in the compiler workflow | merged |
| #408 | kqueue watch on each known input file of the pack watcher, darwin only | merged `149c8786d7` |

#408 is four commits:
1. `3b0a0ae131`: `createFileWatches` and the pack watcher's use of it.
2. `6323523965`: a watch closed by `hold` before it reported its file being replaced or deleted (a `rename` event) reports it then.
3. `34287ae9b4`: `soak:watch --files-only`, backed by `WatchOptions.directoryWatches`, plus the route witnesses.
4. `7f34c331e8`: evidence doc.

Its strict chain (42747373337) and macOS case (42750262764) passed on `34287ae9b4`.

**The pack build was written anew on 2026-12-23** (`dcc25001a4`, `5fe4a35cbd`), and the watcher with it. It keeps #342's
and #408's watches. What changed: it compares what its files hold with what the last build read; one watcher makes every
build of `npm run dev`; the separate frontend watcher is gone, since a dev server serves the frontend from its source. Both
dev servers got a watch on each file they serve the same day.

## Code map

- **`packages/apack-cli/src/build/watch.ts`:** the pack watcher, `startPackBuildWatcher`. `apack pack build --watch`, which
  `npm run dev` starts for the shipped pack, and `apack pack dev` run it.
  - `watchedFiles` is the one list of the files a build starts from: the pack's own, npm's record of what is installed, the
    sources of the checkout's packages, and what is built of any other linked package.
  - `readWatchedInputs` hashes them. A pass builds when they are not what the last build read, so events are hints and the
    inputs are the truth. It lists them anew each time, so whatever asks for a pass also finds a new file.
  - `watchedDirectories` holds the folders, and `createFileWatches` each file, on macOS and Linux.
  - `coalescingRunner` debounces and coalesces requests for a pass.
- **`packages/apack-cli/src/build/input-subscriptions.ts`:** `createInputSubscriptions` (directory watches, held open) and
  `createFileWatches`, the watches for known files. On macOS it handles kqueue arming, inode keys and replace-on-close; on Linux
  it is a watch on each file's folder.
- **`packages/apack-host/src/build/served-file-watches.ts`:** `servedFileWatchesPlugin`, a Vite plugin that both dev servers
  have: the renderer's (`packages/renderer/vite.config.ts`) and `apack pack dev`'s (`packDevServerConfig` in
  `packages/apack-cli/src/build/fe-bundler.ts`).
  - On macOS it opens an `fs.watch` on each file the server has read, which is kqueue, and on Linux one on each folder of
    those (`folder-watches.ts` beside it). Vite's own watcher stays as it comes, and is what notices a new file and a folder.
  - A watch's event only asks for a look. The file's inode, time and size say whether it was saved, or that it is gone, and a
    save that both watchers report reaches the window once.
- **`packages/dev-mode.js`:** `npm run dev`. **Three processes** each watch on their own:
  - the pack's watcher, `apack pack build --watch`;
  - this one, with the renderer's Vite server, which serves the window and the shipped pack's frontend from their sources;
  - the server's `tsup --watch` (`build:dev:watch` in `packages/server/package.json`).
- **`packages/main/src/modules/api-server/dev-reloader.ts`:** `fs.watch` on the server's bundle, so kqueue.
- **`apack-git`'s `src/watcher.ts` (the git engine, in a repository of its own):** watches the *user's* repositories. This is a product feature, not the dev loop, and a separate question.
  - It watches the working tree and the git directories through its `src/directory-watch.ts`: Node's recursive `fs.watch` on macOS and Windows, so FSEvents on macOS, and one plain `fs.watch` per directory on Linux, which has no watch over a tree. No native watcher library is loaded on any platform.
  - **The Linux watcher, run** (2026-11-11, Linux test container: linux arm64, Node 24.22.2, two CPUs): through real inotify it reported an edit three directories down, watched a directory that appeared to its depth, reported nothing from an ignored directory, let go of deleted directories' watches, and said so when the watched directory itself was deleted. Closing a watch as its directory, or a directory under it, was deleted, 300 rounds in one process: no close refused and no inotify watch left with the process, where `@parcel/watcher` left 8, 15 and 8 of 31 (below).
  - **Why `@parcel/watcher` is not loaded on any platform** (measured 2026-11-10: darwin arm64, Node 24.16.0, `@parcel/watcher` 2.5.6, load 5 to 8):
    - **Its macOS backend frees its event stream twice.** When the watched directory is deleted, `FSEventsCallback` stops and releases the stream on its own thread without the lock, while `unsubscribe` does the same on a worker thread (`src/macos/FSEventsBackend.cc`). Upstream has it open as #271; the file is the same on its main branch and in 2.6.0.
    - With the library alone in the process, 8 processes of 200 rounds each:

      | Sequence | Died of heap corruption |
      |---|---|
      | close one watch, delete its directory in the same turn | 7 of 8 |
      | start closing, one event-loop turn, delete | 8 of 8 |
      | close two watches (tree and `.git`), delete | 4 of 8 |
      | delete, one turn, close and wait | 1 of 8 |
      | close and wait, then delete | 0 of 8 |
      | create and delete subdirectories, then close | 0 of 8 |

    - Node's `fs.watch` over the third, fourth and sixth sequences: 0 of 8 each.
    - In this repo it killed a spec worker about one run in three, since a spec stops the code system and deletes its directory. macOS filed five reports that day, each `memory corruption of free block` in a process with the binding loaded, three of them caught inside elmdb's allocations: the watcher shares its process with the database.
    - **Its Windows backend** frees a subscription whose `OVERLAPPED` the kernel still holds, on every `unsubscribe` (upstream #262, open). Read against the shipped source, not run.
    - **Its Linux backend refuses to close a watch whose directory was deleted moments before, and leaves watches behind.** Run 2026-11-10 in the Linux test container (linux arm64, Node 24.22.2, glibc 2.36, two CPUs):
      - `InotifyBackend::unsubscribe` throws at the first `inotify_rm_watch` the kernel refuses, which it does for a directory already deleted whose deletion the backend has not yet processed (`src/linux/InotifyBackend.cc`). The close rejects with `Unable to remove watcher: Invalid argument`.
      - The same six sequences, 8 processes of 200 rounds each, the refusal caught: no process died, plain or under glibc's heap checks (`MALLOC_CHECK_=3`, `MALLOC_PERTURB_=165`), 96 processes in all. Closes refused, plain and checked:

        | Sequence | Plain | Heap checks on |
        |---|---|---|
        | close one watch, delete its directory in the same turn | 13 | 62 |
        | start closing, one event-loop turn, delete | 99 | 358 |
        | close two watches (tree and `.git`), delete | 213 | 501 |
        | delete, one turn, close and wait | 366 | 337 |
        | close and wait, then delete | 0 | 0 |
        | create and delete subdirectories, then close | 306 | 315 |

      - **What a refused close leaves:** over a tree of 30 directories, with directories made and deleted and the watch closed at once, three refusals left 8, 15 and 8 of its 31 inotify watches with the process. A second close resolved and took none of them back. The closed watch reported nothing more.
      - In an earlier run, where the probe did not catch the refusal and each process exited on its first one, one process of 8 under heap checks died of a segmentation fault as it exited. Not seen in the 96 processes above.
      - **The shipped watcher there** (`GitWatcherService` over a real repository): a hint 209 to 272 ms after a tracked edit, a file made in a new directory, an index change, a ref change, a commit and the checkout's deletion; none for a write inside an ignored directory; and 211 and 272 ms after an edit and an index change in a checkout made again at the same path, once `check()` had run. The library reported the deletion of the directory it watched, which is what its subscriber reads as the watch having ended.
      - Every close in `watcher.ts` catches a refusal. Nothing takes the watches back: they stay until the process exits or their directories are deleted, and they count against `fs.inotify.max_user_watches`, which is one limit for all of a user's processes.
    - **Cost on macOS**, same day. One write reached JavaScript in 9 to 11 ms through `fs.watch` and 63 to 65 ms through the library (median of 20). A 20,000-file flood written by another process cost the watching process 80 ms of CPU through `fs.watch` and 635 ms through the library. The same flood inside an ignored directory cost 63 ms through `fs.watch`, which drops its 20,401 callbacks in JavaScript, and 3 ms through the library, which never hears of them.
    - **A directory deleted and made again at the same path:** `fs.watch` on macOS reports on the new one. The library reports nothing more, so its subscriber says the watch ended.
    - **What `fs.watch` gives up:** libuv skips FSEvents' dropped-event flags (`kFSEventsSystem`, `src/unix/fsevents.c`), so a drop is not an error here. The recorder above saw FSEvents raise none for 249 lost saves, and reading again is what covers a loss either way.
    - **Why not Node's watch on Linux too:** it opens a watch on every file as well as every directory, and reads the whole tree before it returns (`lib/internal/fs/recursive_watch.js`, v24.16.0).
    - The scripts were in a session scratchpad and are not in the repo.
  - It treats an event as a hint: git is asked whether the status or a ref changed, and only a difference is announced.
  - **A hint that names files is answered by reading those files** (`GitRepository.loadNoted`), not the whole status. Measured 2026-11-10 on darwin arm64 with git 2.38.1, over 100,000 tracked files with one edited:
    - **Git alone** (load 5.9, median of 9): a whole status 315 ms; a status of the one path 26 ms, of its directory 28 ms, of 50 paths 105 ms. Git matches each path against every file it tracks, which is why no more than 32 are read this way.
    - **Through `GitRepository`** (load 9.6, median of 9, Node 24.16.0): a check that reads everything 294 to 341 ms; a check that reads the one path noted 29 to 32 ms.
    - **Asked about one path, git says less than a whole status does in four ways**, each seen on that git. A staged rename comes back as an addition. A file added without its content, beside a deleted one, comes back as a deletion where the whole status pairs them as a rename. A path inside a submodule or a nested repository comes back as nothing, where the whole status has one entry at its directory. A name spelled in another case comes back as nothing where git ignores case, unless the path is marked `icase`. The first two read the whole status; the last two ask differently.
    - The engine's `tests/noted-paths.spec.ts` holds each of these to what a whole status says. Nine edits that each remove one rule were tried on a copy of `git.ts`, and each failed at least one case.
  - What no event reported is found by reading again when a window gains focus, a terminal command finishes or an agent's turn ends (`CHECK_FOR_EXTERNAL_CHANGES`).
- **`packages/default-setup/src/features/code/be/open-files.ts`:** watches each file that is open in an editor by
  itself, with chokidar's `useFsEvents: false`, so kqueue. An event asks for a look there too: the file's inode, time
  and size say whether it is another version.
- **Soak:** `packages/apack-cli/scripts/soak-watch.ts`, `soak-bystander.mjs`, `soak-rounds.ts`, with `tests/build/soak-rounds.spec.ts`.
- **Tests**, in `packages/apack-cli/tests/build/`:
  - `watcher.spec.ts`: the watcher's rules, one event at a time. `watch.integration.spec.ts`: the real process and real watches.
  - `input-subscriptions.spec.ts`: the watches, with `fs.watch` faked. `input-subscriptions-live.integration.spec.ts`: with
    real saves, on macOS, and the watches for known files on Linux too.
  - `fe-bundler-dev-server.integration.spec.ts`: what a pack's dev server watches, and that its window has each save, however
    the file was saved. On macOS no folder reports anything there. `packages/renderer/tests/dev-pack-hmr.integration.spec.ts`
    asks the same of the window's own server, and `packages/apack-host/tests/build/served-file-watches.spec.ts` of the plugin
    alone, with `fs.watch` faked, for macOS and Linux on whichever system it runs.

**Library versions in this tree:**
- Vite 7.3.8 bundles chokidar 3.6.0, which uses the `fsevents` package on macOS unless told otherwise. Told otherwise, it
  loses a file that a save replaces ([measured](#evidence)).
- tsup 9.0.0 depends on chokidar 5.0.0, which has no `fsevents`. It opens an `fs.watch` on each file and on each folder
  (`_handleFile` and `_handleDir` in its `handler.js`), so on macOS a save of a file it knows comes by kqueue. It opens the
  watch anew when a save replaced the file. **Read in its source, not measured.**

## Open items

1. **New files that nothing imports.**
   - **Why it matters:** default-setup's content sources are picked up by folder (`content` in its `pack.ts`). A new prompt or action file is therefore a real case, not only a code file waiting for its import.
   - **What we have:** Node has no kqueue watch on a directory, so a new file arrives through FSEvents, which is subject to the same stalls, or with the next pass that anything else asks for.
2. **Window-focus check.** Not built.
3. **Linux and Windows.** The stall has not been observed there. `pack-build.yml` runs the watcher's specs and the pack dev
   server's on both.
   - **On Windows the dev servers have Vite's own watcher alone.** A watch on a file is one on its folder there, and outlives
     the file. Two things it leaves: of two saves within 50 ms it tells of the first alone, and a file that was gone for a
     moment is watched again only some time after a window asked for it.

## The rejected plan, and why it is weak

Proposed: one "dev-session file-change hub" in `@apackdev/host/build` owning every kqueue watch, a Vite plugin fed by it, a
script on tsup's build API in place of `tsup --watch`, and for new files a re-scan on each pass, on window focus and on git
events. About four days.

- **It builds infrastructure before checking configuration.** Checked since: Vite's own two options are not enough on macOS
  ([measured](#evidence)), and one plugin of about 200 lines of code is.
- **The "hub" spans three processes** (`dev-mode.js`, the pack build, `tsup`). "One owner" then means an IPC channel and a lifecycle that does not exist today, which is a bigger change than it sounds.
- **It hand-rolls a second watcher inside Vite** by reaching into `server.watcher`. That is version-coupled, and duplicating events is the main risk.
  The plugin there is now does emit on `server.watcher`. That and everything else it uses is in Vite's documented interface,
  and it tells an event reported twice by what the file is.
- **It treats "events are hints" as solved only for the pack watcher.** It doesn't ask whether the dev session could assert freshness end to end, so that a missed event is detected wherever it happened. An example would be the app or each server reporting the identity of the inputs it built from, compared on focus against disk.
- **The new-file re-scan triggers were chosen by hand** (focus, git) rather than derived from what actually adds files.
- **There was no plan to measure first.** The recorder is gone, and nothing in the dev session counts stale serves today.

## Leads for a better path (each a hypothesis to verify)

- **New files are on FSEvents in every process**, since Node has no other watch on a folder. This item still needs its own answer.
- **End-to-end freshness, if per-route fixes are not enough.**
  - Each producer (the pack build, the API bundle, Vite's served modules) records the identities of the inputs it last built from. The pack build does, in its receipt (`packages/apack-host/src/build/pack-receipt.ts`).
  - The dev session checks them against disk on a meaningful trigger and rebuilds what is stale.
  - This is the Bazel and Buck stance ("events are hints, verify with content"), and it covers new files and every route at once. The cost is defining the identity per producer.
- **Measure before building.**
  - Restore a recorder, or add a dev-session counter of "built from stale inputs" detections, so any fix can show what it rescued.
  - The `soak:watch` witnesses already time `fs.watch` and Vite's chokidar route per round.

## Constraints from the user (standing)

- No attribution lines in commits or PRs. Never `git stash`. Never kill processes by pattern, only by a captured PID.
- Never launch the app without an isolated `APACK_USER_DATA_DIR`.
  - Never read or write `~/Library/Application Support/apack`, `~/Library/Logs/apack`, or what the app left in either
    place under its earlier name.
  - Never touch `main.jsonl`.
- Don't edit version or release metadata. Don't merge unless asked. No draft PRs. Remote branch deletes need an explicit ask.
- No mutation testing of process-control code on this machine.
- Use Node 24.12 or later (`$HOME/.nvm/versions/node/v24.16.0/bin`); the shell defaults to 23.11.1.
- New tests add no wall-clock deadline (lint's `apack/test-waits` and `apack/clock`). Use `settles()` from
  `@apackdev/sdk/testing`.
- No polling or timer-driven workarounds; prefer event-driven designs.
  - The user wants options with real trade-offs, not an elaborate refactor by default.
  - The user wants plain, succinct writing.
- A case with real watches goes in `*.integration.spec.ts`, and one that only macOS shows says so (`it.runIf`). Strict
  acceptance, which runs on macOS: `gh workflow run ci.yml --ref <branch> -f strict_chain=true`.
- Prove timing work under load: `npm run stress -- --runs 1 --busy 10 <command>`, with the command unquoted.
