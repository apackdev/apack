// Runs a command in the Linux test container, from a Mac: `npm run test:linux -- <command>`.
//
// For what differs there: file events, process signals, case-sensitive paths, and the packages' Linux builds.
//
// The checkout is mounted read-only and copied into a persistent volume, because the container needs its own
// `node_modules` (the Mac's holds macOS binaries) and its own package builds, and because the suites' live
// watchers want an ordinary Linux filesystem rather than a bind mount. Only the first run pays for `npm ci`;
// later runs copy what changed. The packages the lockfile takes from our other repositories' releases install there as
// on any Linux machine, each holding its Linux build. The command's exit code and output pass straight through.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, hash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PACKAGES_PREBUILT_ENV, REPO_ROOT } from '@apackdev/host/build/packages-built';

const PACKAGES = fs.readdirSync(path.join(REPO_ROOT, 'packages'));
const DOCKERFILE = path.join(REPO_ROOT, 'scripts', 'linux', 'Dockerfile');
const short = (text: string | Buffer): string => hash('sha256', text, 'hex').slice(0, 12);
/** Keyed by the Dockerfile's bytes, so changing it builds a new image */
const IMAGE = `apack-linux-test:${short(fs.readFileSync(DOCKERFILE, 'utf8'))}`;
/** One working copy per checkout, so two worktrees never share a container `node_modules` */
const WORK_VOLUME = `apack-linux-work-${short(REPO_ROOT)}`;
const NPM_CACHE_VOLUME = 'apack-linux-npm-cache';
// Bound the whole process tree, native allocations included. Equal memory/swap
// limits allow no additional swap; exhaustion fails the container rather than consuming host swap.
// Renderer module loading fails at Docker's default 64 MiB; keep shared-memory capacity explicit across hosts.
const RESOURCE_LIMITS = ['--memory=6g', '--memory-swap=6g', '--cpus=2', '--shm-size=256m'];
/**
 * The run lock, at the volume's root. Named once because two places must agree on it: the `flock` below and
 * the rsync filter that keeps `--delete` from removing it while this run holds it.
 */
const RUN_LOCK = '.apack-run.lock';

/**
 * What the copy leaves out, as rsync filters. The container installs its own `node_modules`, and makes for itself what
 * is built for a platform or over such a build: the published packages, the shipped pack and the app. What is left out
 * stays as it is in the volume, so its own installs and builds are kept from run to run.
 */
const FILTERS = [
  '--exclude=node_modules',
  ...PACKAGES.map((dir) => `--exclude=/packages/${dir}/dist`),
  '--exclude=/packages/default-setup/.apack',
  '--exclude=/build-manifest.json',
  '--exclude=/build-integrity.json',
  // Scratch, at any depth: other steps create and remove it while this copy runs, and rsync fails on a file that vanished
  '--exclude=.temp/',
];

/**
 * The caches kept in the volume. Every other one under `node_modules/.cache` is deleted by each run, since nothing else
 * would: one volume reached 40 GB that way. A name missing here costs a rebuild and never a wrong answer
 */
const CONTAINER_CACHES = ['apack-chain', 'apack-packages-build', 'eslint', 'tsbuildinfo'];

/**
 * The file at a work volume's root naming the checkout it serves, written by every sync.
 *
 * **A file rather than a volume label**, because `docker volume create` adds no label to a volume that already
 * exists and there is no way to label one afterwards — so a label would only ever describe volumes created after
 * this code, leaving every existing one permanently unidentifiable and the prune below permanently idle.
 * A file is written by the run, so one sync makes any volume identifiable, however old.
 */
const CHECKOUT_FILE = '.apack-checkout';
/**
 * What Docker must have free before a run starts. A run's sync, install and builds grow its volumes by several GB, and
 * a disk that fills mid-run fails it with errors that name neither the disk nor what holds it
 */
const DOCKER_FREE_FLOOR_GB = 8;

const docker = (args: string[], stdio: 'inherit' | 'pipe' = 'pipe') => spawnSync('docker', args, { stdio, encoding: 'utf8' });

function refuse(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

const command = process.argv.slice(2);
if (command.length === 0) refuse('usage: npm run test:linux -- <command> [args...]');

if (docker(['info']).status !== 0) {
  refuse('This runs in the Linux test container, and Docker is not running. Start it (OrbStack: `orb start`) and run again.');
}

if (docker(['image', 'inspect', IMAGE]).status !== 0) {
  process.stderr.write(`Building the Linux test image ${IMAGE} (once per Dockerfile change)…\n`);
  if (docker(['build', '-t', IMAGE, '-f', DOCKERFILE, path.dirname(DOCKERFILE)], 'inherit').status !== 0) {
    refuse(`Building ${IMAGE} failed; its output is above.`);
  }
}

/**
 * Work volumes whose checkout is gone.
 *
 * A volume is keyed by a hash of the checkout's path, so nothing could tell an abandoned volume from a live one
 * — a deleted worktree's `node_modules` and platform builds simply stayed for ever, and one of them reached
 * 40 GB. `CHECKOUT_FILE` carries the path, so "that directory no longer exists" is a fact this can check rather
 * than a guess about age or size.
 *
 * A volume with no such file yet is left alone: it has not synced since this was added, so nothing says whose it
 * is. One run of its own checkout names it, and it becomes prunable like the rest.
 *
 * **Removal is left to Docker to refuse.** A volume a container still has mounted cannot be removed and the
 * error is ignored, so a run in another checkout is never disturbed by this one tidying up.
 */
function pruneAbandonedVolumes(): void {
  const listed = docker(['volume', 'ls', '--format', '{{.Name}}']);
  if (listed.status !== 0) return;
  const kinds = [{ prefix: 'apack-linux-work-', mine: WORK_VOLUME, file: CHECKOUT_FILE, what: 'work' }];
  for (const name of listed.stdout.split('\n').map((line) => line.trim())) {
    const kind = kinds.find(({ prefix }) => name.startsWith(prefix));
    if (kind === undefined || name === kind.mine) continue;
    const read = docker(['run', '--rm', ...RESOURCE_LIMITS, '-v', `${name}:/volume:ro`, IMAGE, 'cat', `/volume/${kind.file}`]);
    const checkout = read.status === 0 ? read.stdout.trim() : '';
    if (!checkout || fs.existsSync(checkout)) continue;
    if (docker(['volume', 'rm', name]).status === 0) {
      process.stderr.write(`Removed the container ${kind.what} volume of ${checkout}, which no longer exists.\n`);
    }
  }
}

/** Refuses a run Docker hasn't the space for, saying where to see what holds it */
function refuseWithoutSpace(): void {
  const read = docker(['run', '--rm', ...RESOURCE_LIMITS, IMAGE, 'df', '-Pk', '/']);
  const free = Number(read.stdout.trim().split('\n').at(-1)?.split(/\s+/)[3]) / 1024 ** 2;
  if (read.status !== 0 || !Number.isFinite(free)) refuse(`Could not read Docker's free space: ${read.stderr.trim()}`);
  if (free < DOCKER_FREE_FLOOR_GB) {
    refuse(
      [
        `Docker has ${free.toFixed(1)} GB free, and a run needs ${DOCKER_FREE_FLOOR_GB}.`,
        'What holds it, volumes by size: docker system df -v. A volume no container uses (LINKS 0) can go: docker volume rm <name>.',
      ].join('\n'),
    );
  }
}

/**
 * A linked worktree's `.git` is a file naming the repository's git dir by absolute path. Mounting that dir at the
 * same path lets git resolve it inside the container, so specs that ask git about this checkout still can.
 */
function gitDirMount(): string[] {
  const dotGit = path.join(REPO_ROOT, '.git');
  if (!fs.statSync(dotGit).isFile()) return [];
  const gitDir = /^gitdir: (.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'))?.[1]?.trim();
  if (gitDir === undefined) return [];
  const common = path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim());
  return ['-v', `${common}:${common}:ro`];
}

pruneAbandonedVolumes();
refuseWithoutSpace();

/** The store of passes in the volume: the repository's own is mounted read-only */
const STORE = '/work/node_modules/.cache/apack-chain';

/**
 * The variables of this process that the command gets too. Not those that are only true here: whether the packages are
 * built, which the volume does for itself, where passes are recorded, and how high a ceiling is, set below
 */
const OWN = [PACKAGES_PREBUILT_ENV, 'APACK_CHAIN_STORE', 'APACK_CEILING'];
const forwarded = Object.keys(process.env).filter((key) => (key.startsWith('APACK_') && !OWN.includes(key)) || key === 'FORCE_COLOR');

/** Where the volume can hold an exclusive lock: the caches, and each pack's `.apack/`, which the sync leaves alone */
const EXCLUSIVE_LOCK_GLOBS = [
  '/work/node_modules/.cache/*/*.lock',
  '/work/node_modules/.cache/*/*/*.lock',
  '/work/.apack/*.lock',
  '/work/packages/*/.apack/*.lock',
  '/work/tests/packs/*/.apack/*.lock',
];
const quote = (arg: string): string => `'${arg.replace(/'/g, `'\\''`)}'`;
/**
 * Copy, install when the lockfile differs from the one the volume last installed from, then make the platform's own
 * builds — under one lock on the
 * volume, because the chain runs two of these steps at once and two copies or two installs into one tree race.
 * The containers share the Linux VM's kernel, so `flock` on a file in the volume holds across them.
 */
const sync = [
  `rsync -a --delete --exclude=/${RUN_LOCK} --exclude=/${CHECKOUT_FILE} ${FILTERS.map(quote).join(' ')} /src/ /work/`,
  // Whose volume this is, for the prune that cannot otherwise tell: see CHECKOUT_FILE
  `printf '%s' ${quote(REPO_ROOT)} > /work/${CHECKOUT_FILE}`,
  // What the rsync exemption would otherwise keep for ever: see CONTAINER_CACHES
  `for entry in node_modules/.cache/*; do [ -e "$entry" ] || continue; case "\${entry##*/}" in ${CONTAINER_CACHES.join('|')}) ;; *) rm -rf "$entry" ;; esac; done`,
  'lock=$(sha256sum package-lock.json | cut -d" " -f1)',
  'if [ "$(cat node_modules/.apack-installed-lock 2>/dev/null)" != "$lock" ]; then',
  '  npm ci --no-audit --no-fund',
  '  echo "$lock" > node_modules/.apack-installed-lock',
  'fi',
  // The platform's own builds, reused when their inputs have not moved
  'npm run -s chain -- --only packages:ensure,build:default-setup --cores 2',
].join('\n');
/**
 * One container at a time per volume, for the whole run rather than the sync alone.
 *
 * **It is `flock` because the kernel releases it when the holder dies**, which is the one way a lock in here
 * can be resolved: a container cannot tell a dead sibling's record from a live one — its hostname is the
 * instance's and `boot_id` is the host kernel's, so there is nothing to compare a pid against. A lock file
 * naming a pid and a hostname, which is what the pools write, is therefore held for ever once its container
 * is gone (`exclusive-lock.ts`'s foreign-machine branch, correctly, cannot resolve it).
 *
 * So the orphans are cleared here, under this lock, where they are provably orphans: holding it means no
 * other container is working in this volume, so no live pool run owns one. Without that, killing a run would wedge
 * every later one until the file was deleted by hand inside the container.
 *
 * Two runs sharing a volume was never safe anyway — they share `node_modules` and the platform builds the
 * sync phase makes — so a second refuses rather than waiting, naming what holds it.
 */
const run = [
  `exec 9>/work/${RUN_LOCK}`,
  'if ! flock -n 9; then',
  '  echo "another test:linux run holds this checkout\'s container volume (apack-linux-work)." >&2',
  `  echo "Wait for it to finish, or stop it: docker ps --filter ancestor=${IMAGE}" >&2`,
  '  exit 1',
  'fi',
  // What a container that was killed left: this run holds the only slot, so nobody is at work here
  `rm -rf ${STORE}/at-work`,
  // And every lock `holdExclusiveLock` writes — the chain's, a pack build's, a package build's. Each names its holder's
  // hostname, and a container's is never seen again, so a lock left by one stopped mid-build counts as held for ever
  // and refuses every later run. Recognised by that format rather than listed by name, because a list is how the
  // pack build's lock outlived the chain's being cleared; the volume is excluded from the sync, so nothing else would
  `for f in ${EXCLUSIVE_LOCK_GLOBS.join(' ')}; do [ -f "$f" ] && grep -q '"machine"' "$f" && rm -f "$f"; done; true`,
  `bash -ec ${quote(sync)}`,
  // `exec` keeps fd 9, so the lock is held for as long as the command runs
  `exec ${command.map(quote).join(' ')}`,
].join('\n');
const script = ['set -e', run].join('\n');

/**
 * The one bound on a run as a whole, on the clock: a backstop like a CI job's own limit, which no run that is working
 * reaches however busy the machine is. It is what ends a loop that spins: inside the container CPU time says more than
 * was done, so nothing there is held to a ceiling (`APACK_CEILING`).
 *
 * The container is stopped by the name it was given here, not by its client: a `docker run` killed outright leaves its
 * container running.
 */
const CONTAINER = `apack-linux-${process.pid}-${randomBytes(4).toString('hex')}`;
const RUN_LIMIT_MS = 4 * 3_600_000;
let ranOut = false;

const child = spawn(
  'docker',
  [
    // IPv4 loopback only, as on CI's Linux runners: with IPv6 up, `localhost` resolves to ::1 first here, so a
    // dev server binds where a client dialling 127.0.0.1 cannot reach it
    'run',
    '--rm',
    '--init',
    '--name',
    CONTAINER,
    ...RESOURCE_LIMITS,
    '--sysctl',
    'net.ipv6.conf.all.disable_ipv6=1',
    '-v',
    `${REPO_ROOT}:/src:ro`,
    '-v',
    `${WORK_VOLUME}:/work`,
    '-v',
    `${NPM_CACHE_VOLUME}:/root/.npm`,
    ...gitDirMount(),
    ...forwarded.flatMap((key) => ['-e', key]),
    // Set here and never forwarded: the VM counts the host's load as its CPU, so a ceiling held to its size there fires
    // on a busy host, whatever the Mac's own setting is
    '-e',
    'APACK_CEILING=off',
    '-e',
    `APACK_CHAIN_STORE=${STORE}`,
    IMAGE,
    'bash',
    '-c',
    script,
  ],
  { stdio: 'inherit' },
);

// Docker forwards these to the container's init, which stops the command and lets `--rm` clean up
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
const limit = setTimeout(() => {
  ranOut = true;
  console.error(
    `\ntest:linux ran past its ${RUN_LIMIT_MS / 3_600_000}h limit on the clock, which only a loop that spins reaches: stopping ${CONTAINER}`,
  );
  spawnSync('docker', ['stop', '--time', '10', CONTAINER], { stdio: 'ignore' });
}, RUN_LIMIT_MS);
child.on('close', (code, signal) => {
  clearTimeout(limit);
  process.exitCode = ranOut ? 124 : (code ?? (signal === null ? 1 : 128));
});
