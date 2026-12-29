import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  bundleExists,
  firstRequirement,
  holdAppPlace,
  installedVersion,
  listAppReleases,
  pickAppRelease,
  processesOf,
  PRODUCT_NAMES,
  requirementOf,
  runProgram,
  stageRelease,
  type Download,
  type PublishedAppChannel,
  type Release,
  type RunProgram,
} from '@apackdev/host/app-releases';
import { replaceDir } from '@apackdev/host/replace-dir';
import { execFileWhileWorking, pollWhileWorking, processWork } from '@apackdev/sdk/progress';
import semver from 'semver';

/** Quit this bundle gracefully, including instances using nondefault profiles. Never kill it. */
async function quitApp(
  product: string,
  log: (message: string) => void,
  appPath = path.join('/Applications', `${product}.app`),
): Promise<void> {
  /** One of the bundle's processes, or nothing once none is left. This one may be of it too, as the app has a command line */
  const running = async (): Promise<number | undefined> => (await processesOf(appPath)).find(({ pid }) => pid !== process.pid)?.pid;
  const first = await running();
  if (first === undefined) return;
  log(`Quitting ${product}...`);
  try {
    await execFileWhileWorking('osascript', ['-e', `tell application ${JSON.stringify(appPath)} to quit`], { timeout: 10_000 });
  } catch {
    // An app may already be quitting; the process check below decides whether replacement can proceed.
  }
  // For as long as the app is working to quit: one shutting down on a busy machine is slow, and only a stall is stuck
  await pollWhileWorking(async () => ((await running()) === undefined ? true : undefined), {
    work: processWork(first),
    pollMs: 250,
    what: `${product} is still running. Quit it and run this again; its bundle was not changed. Asked to quit, it`,
  });
}

export interface AppCommandOptions {
  action: 'install' | 'upgrade' | 'uninstall';
  channel: PublishedAppChannel;
  version?: string;
  replace?: boolean;
  force?: boolean;
  relaunch?: boolean;
}

/** System boundaries injected by fixture tests; never exposed as CLI destination overrides. */
export interface AppCommandDependencies {
  applicationsDir?: string;
  listReleases?: () => Promise<Release[]>;
  download?: Download;
  run?: RunProgram;
  quit?: typeof quitApp;
  log?: (message: string) => void;
}

/** Download and validate first; preserve the existing bundle until a staged replacement is ready. */
export async function manageInstalledApp(options: AppCommandOptions, deps: AppCommandDependencies = {}): Promise<void> {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error(
      `apack install and upgrade manage the macOS app on Apple Silicon only (current platform: ${process.platform}/${process.arch}); the Windows and Linux builds are on the release page, https://github.com/apackdev/apack/releases.`,
    );
  }
  const { action, channel } = options;
  const product = PRODUCT_NAMES[channel];
  const applications = deps.applicationsDir ?? '/Applications';
  const appPath = path.join(applications, `${product}.app`);
  const log = deps.log ?? console.log;
  const run = deps.run ?? runProgram;
  const quit = deps.quit ?? quitApp;
  using _held = holdAppPlace(appPath, `apack ${action}`);
  const exists = bundleExists(appPath);
  if (action === 'install' && exists && !options.replace) {
    throw new Error(`${appPath} is already installed. Use --replace to replace it, or apack upgrade to update it.`);
  }
  if (action === 'upgrade' && !exists) throw new Error(`${product} is not installed. Run apack install first.`);
  if (action === 'uninstall') {
    if (!exists) {
      log(`${product} is not installed.`);
      return;
    }
    await quit(product, log, appPath);
    fs.rmSync(appPath, { recursive: true, maxRetries: 5 });
    log(`Uninstalled ${product}. Your data and settings were kept.`);
    return;
  }

  const have = exists ? installedVersion(appPath) : null;
  if (action === 'upgrade' && !have) throw new Error(`Cannot read the installed app's version. Use apack install --replace to repair it.`);
  log(`Looking for ${options.version ?? 'the latest'} ${product} release...`);
  const releases = await (deps.listReleases ?? (() => listAppReleases({ isAnonymous: false })))();
  const release = pickAppRelease(releases, channel, { version: options.version });
  if (!release)
    throw new Error(`Could not find a complete ${product} ${options.version ?? 'latest'} release with its mac-arm64 zip and sha256.`);
  if (action === 'upgrade' && have && !options.force && semver.gte(have, release.version)) {
    log(`${product} ${have} is already installed; selected release is ${release.version}. Use --force to reinstall or downgrade.`);
    return;
  }
  log(`Downloading ${release.file.name}...`);
  const requirement = (exists && (await requirementOf(appPath, run))) || firstRequirement(channel);
  const staged = await stageRelease({ release, channel, appPath, requirement, download: deps.download, run });
  using cleanup = new DisposableStack();
  cleanup.defer(() => fs.rmSync(staged, { recursive: true, force: true, maxRetries: 5 }));
  if (exists) await quit(product, log, appPath);
  // Recheck at the last moment: an app installed outside this CLI also needs explicit replacement.
  if (action === 'install' && !options.replace && bundleExists(appPath)) {
    throw new Error(`${appPath} appeared during installation. Run again with --replace.`);
  }
  replaceDir(staged, appPath);
  log(`${product} ${release.version} installed at ${appPath}.`);
  if (options.relaunch) await run('open', [appPath]);
}
