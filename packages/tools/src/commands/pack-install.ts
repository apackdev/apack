import * as fs from 'node:fs';
import * as path from 'node:path';
import { readSettingsOverrides } from '@apackdev/host/database';
import { installPack, installPackFromLocal, readAppPackSources, readHostCompatibility, readInstalledPacks } from '@apackdev/host/packs';
import { HOST_PACK_ID } from '@apackdev/sdk/define';
import { hostPackagesDir, parseHostFlags } from '../app/pack-host.ts';
import { withPackMutation } from '../app/pack-mutation.ts';
import { parseStorageProfile, profileLabel, targetDataContext, TARGET_ENV_USAGE } from '../utils.ts';

const USAGE = 'Usage: apack pack install <source> --host <path> [--profile <name>]';

const HELP = `
${USAGE}

Source can be:
  ./path/to/pack        Local directory
  /absolute/path        Local directory
  archive.tgz           Local archive (.tgz, .zip)
  https://example.com/pack.tgz   URL to archive
  owner/repo[@tag]      GitHub release

Options:
  --host <path>         The app the pack is for: a checkout or an .app bundle
  ${TARGET_ENV_USAGE}
`.trim();

/** `registry` is a bare pack name, resolvable only through apack.dev; `undefined` is a GitHub slug. */
function detectSourceKind(input: string): 'local' | 'url' | 'registry' | undefined {
  if (input.startsWith('http://') || input.startsWith('https://')) return 'url';
  if (input.startsWith('.') || input.startsWith('/') || input.startsWith('~')) return 'local';
  if (input.endsWith('.zip') || input.endsWith('.tgz') || input.endsWith('.tar.gz')) return 'local';
  if (fs.existsSync(path.resolve(input))) return 'local';
  if (input.includes('/')) return undefined; // GitHub slug
  return 'registry';
}

export async function install(args: string[]): Promise<void> {
  const { env, profile, args: rest } = parseStorageProfile(args);
  const { host, release, prebuilt, args: sources } = parseHostFlags(rest);
  const [source, ...others] = sources;
  if (!source || source === '--help' || source === '-h') {
    console.log(HELP);
    return;
  }
  if (release || prebuilt || others.length > 0 || source.startsWith('-')) throw new Error(USAGE);
  const kind = detectSourceKind(source);
  if (kind === 'registry') {
    throw new Error(`No pack registry can be asked for "${source}" yet. Give a local path, a URL or a GitHub repository (owner/repo).`);
  }

  const context = targetDataContext(env, profile);
  const { packsDir, userDataDir, installedPacksFile } = context;
  const { result, hostVersion } = await withPackMutation(context, 'install', async () => {
    const shipped = readAppPackSources(hostPackagesDir(host));
    const shippedIds = new Set([...shipped.sources, ...shipped.problems].map(({ id }) => id));
    const { version, packFormat } = readHostCompatibility(userDataDir);
    const options = {
      hostVersion: version,
      packFormat,
      installedPacksFile,
      settingsOverrides: () => readSettingsOverrides(userDataDir),
      beforePlace: ({ id }: { id: string }) => {
        if (id === HOST_PACK_ID) throw new Error('The native host is not an installable pack');
        const record = readInstalledPacks(installedPacksFile, { strict: true }).find((installed) => installed.id === id);
        if (shippedIds.has(id) || record?.updatesWith === 'app') {
          throw new Error(
            `"${id}" comes with apack. To use your own version, choose “Replace with your own…” in Settings → Installed packs.`,
          );
        }
      },
    };
    const installed =
      kind === 'local' ? await installPackFromLocal(source, packsDir, options) : await installPack(source, kind, packsDir, options);
    return { result: installed, hostVersion: version };
  });

  if (!hostVersion) {
    console.warn(
      `\n  Note: the pack's hostVersion wasn't checked. apack${profileLabel(env, profile)} records its version when it starts with this data dir.`,
    );
  }
  console.log(`\nInstalled "${result.name}" v${result.version}${profileLabel(env, profile)}`);
  console.log(`  Location: ${result.dir}`);
  console.log(`\nOpen apack to load the pack.`);
}
