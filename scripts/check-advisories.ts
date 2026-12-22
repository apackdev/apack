/**
 * Whether a package this repo installs has a known security advisory: `npm run check:advisories`.
 *
 * It asks npm's registry about the versions `package-lock.json` pins, so it needs the network and no install. Exits 0
 * with none, 1 naming each one nobody accepted (`ACCEPTED_ADVISORIES`, `lib/advisories.ts`), and 3 when the registry
 * gave no answer, which is not the same as a clean one.
 *
 * **It is not a chain step.** The chain asks whether a change is good, and its cached answers hold while their inputs
 * don't move; an advisory is published while nothing here moves, and would fail a change that has nothing to do with
 * it. A release is what ships the packages, so `build/release/release.sh` runs it and refuses on either exit.
 */
import { execFile } from 'node:child_process';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { ACCEPTED_ADVISORIES, judgeAdvisories, NoAuditAnswer, readAdvisories } from './lib/advisories.ts';

/** `npm audit` exits 1 when it finds anything, so its exit code says nothing its report doesn't */
const report = await new Promise<string>((resolve) => {
  execFile(
    'npm',
    ['audit', '--package-lock-only', '--json'],
    { cwd: REPO_ROOT, maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' },
    (_error, stdout) => resolve(stdout),
  );
});

try {
  const { open, stale } = judgeAdvisories(readAdvisories(report), ACCEPTED_ADVISORIES);
  for (const { id, package: name, severity, title, range, copies } of open) {
    process.stderr.write(`${name} ${range} — ${severity}: ${title}\n  https://github.com/advisories/${id}\n  ${copies.join('\n  ')}\n`);
  }
  for (const { id, package: name } of stale) {
    process.stderr.write(
      `${id} (${name}) is accepted and no longer found: delete its entry (ACCEPTED_ADVISORIES, scripts/lib/advisories.ts)\n`,
    );
  }
  if (open.length) {
    process.stderr.write(
      `\n${open.length} known ${open.length === 1 ? 'advisory' : 'advisories'}. Take a fixed version: in the manifest that names the package,`
        + " or in the root's `overrides` where another package pins it.\n",
    );
  }
  if (open.length || stale.length) process.exitCode = 1;
  else
    process.stdout.write(`No known advisories${ACCEPTED_ADVISORIES.length ? ` beyond the ${ACCEPTED_ADVISORIES.length} accepted` : ''}\n`);
} catch (error) {
  if (!(error instanceof NoAuditAnswer)) throw error;
  process.stderr.write(`Not checked: ${error.message}\n`);
  process.exitCode = 3;
}
