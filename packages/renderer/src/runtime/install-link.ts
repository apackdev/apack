// An install asked for from outside the app: `apack://install?pack=<slug>&sourceKind=<kind>&sha256=<hash>`, which the
// platform hands the window as parameters. Any web page can open one, and a pack runs with the user's own rights, so a
// link never installs anything by itself: what it names is shown to the user, who says yes to exactly that.
import type { PacksAsks } from '@apackdev/host/fe';
import { confirm, notify, openSettings } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { changePack } from './pack-changes.ts';

type InstallRequest = PacksAsks['install']['args'] & { sourceKind: 'github' | 'url' };

const GITHUB_SLUG = /^[\w-]+\/[\w.-]+(@[^\s@]+)?$/;

/**
 * What a link's parameters ask for, or why they are refused. A link reaches only what can be named to the user and checked
 * once downloaded: a GitHub release, whose checksum is published beside it, or an https archive whose checksum the link
 * carries.
 */
export function readInstallLink(params: Record<string, string>): { request: InstallRequest } | { problem: string } {
  const { pack: packSlug, sourceKind, sha256 } = params;
  if (!packSlug) return { problem: "The link doesn't name a pack." };
  if (sha256 !== undefined && !/^[a-f\d]{64}$/i.test(sha256)) return { problem: "The checksum (sha256) in the link isn't valid." };
  if (sourceKind !== undefined && sourceKind !== 'github' && sourceKind !== 'url') {
    return { problem: `A link can't install a pack from “${sourceKind}”.` };
  }
  const pin = sha256 === undefined ? {} : { sha256: sha256.toLowerCase() };

  if (sourceKind === 'url' || /^https?:/i.test(packSlug)) {
    if (!URL.canParse(packSlug) || new URL(packSlug).protocol !== 'https:') return { problem: "The pack's address must start with https." };
    if (!sha256) return { problem: "The link doesn't include the pack's checksum (sha256)." };
    return { request: { packSlug: new URL(packSlug).href, sourceKind: 'url', ...pin } };
  }
  if (!GITHUB_SLUG.test(packSlug)) return { problem: `“${packSlug}” isn't a GitHub repository (owner/repo).` };
  return { request: { packSlug, sourceKind: 'github', ...pin } };
}

/** What the pack is called, and all that is known of it before it is there: whose it is, and where it comes from */
function describe({ packSlug, sourceKind, sha256 }: InstallRequest): { name: string; facts: string[] } {
  const checksum = sha256 ? [`Checksum: ${sha256}`] : [];
  if (sourceKind === 'url') {
    const { host, pathname } = new URL(packSlug);
    return { name: pathname.split('/').at(-1) || host, facts: [`Publisher: ${host}`, `Source: ${packSlug}`, ...checksum] };
  }
  const [repository, version = 'latest release'] = packSlug.split('@');
  const [publisher, name] = repository.split('/');
  return { name, facts: [`Publisher: ${publisher}`, `Source: github.com/${repository}`, `Version: ${version}`, ...checksum] };
}

const WARNING =
  'A link from outside apack asked to install this pack. Packs have the same access to your files and accounts as you do. Only install packs from publishers you trust.';

/** A link's question is open. One that is opened meanwhile asks nothing, so that a page that opens many asks once */
let isAsking = false;

/** What a window does with an install link that the platform hands it */
export async function installFromLink(params: Record<string, string>): Promise<void> {
  if (isAsking) return;
  const link = readInstallLink(params);
  if ('problem' in link) {
    notify({ kind: 'error', title: "Couldn't install the pack from the link", text: link.problem });
    return;
  }
  const { request } = link;
  const { name, facts } = describe(request);
  isAsking = true;
  // Dangerous, so that the next Enter of whoever is typing when it opens is no yes
  const isAgreed = await confirm({ title: `Install ${name}?`, text: [WARNING, '', ...facts].join('\n'), action: 'Install', danger: true });
  isAsking = false;
  if (!isAgreed) return;
  openSettings('packs');
  try {
    await changePack(request.packSlug, 'Installing', 'install', request);
    notify({ kind: 'success', title: `${name} is installed` });
  } catch (error) {
    notify({ kind: 'error', title: `Couldn't install ${name}`, text: errorMessage(error) });
  }
}
