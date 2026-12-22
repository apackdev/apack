// An install asked for from outside the app: `apack://install?pack=<slug>&sourceKind=<kind>&sha256=<hash>`, which the
// platform hands the window as parameters. Any web page can open one, and a pack runs with the user's own rights, so a
// link never installs anything: it opens the Packs surface, which shows what was asked for and waits for a yes.
import { untypedOpenSurface } from '@apackdev/sdk/fe';
import { HOST } from '../../../refs.ts';

export interface PackInstallRequest {
  packSlug: string;
  sourceKind: 'github' | 'url';
  sha256?: string;
}

/** What a link's parameters ask for, or why they are refused */
export type InstallLink = { request: PackInstallRequest } | { problem: string };

const GITHUB_SLUG = /^[\w-]+\/[\w.-]+(@[^\s@]+)?$/;

/**
 * Reads a link's parameters. A link reaches only what can be named to the user and checked once downloaded: a GitHub
 * release, whose checksum is published beside it, or an https archive whose checksum the link carries.
 */
export function readInstallLink(params: Record<string, string>): InstallLink {
  const { pack: packSlug, sourceKind, sha256 } = params;
  if (!packSlug) return { problem: 'it names no pack' };
  if (sha256 !== undefined && !/^[a-f\d]{64}$/i.test(sha256)) return { problem: 'its sha256 is not a checksum' };
  if (sourceKind !== undefined && sourceKind !== 'github' && sourceKind !== 'url') {
    return { problem: `a link can't install from a "${sourceKind}" source` };
  }
  const pin = sha256 === undefined ? {} : { sha256: sha256.toLowerCase() };

  if (sourceKind === 'url' || /^https?:/i.test(packSlug)) {
    if (!URL.canParse(packSlug) || new URL(packSlug).protocol !== 'https:') return { problem: 'its address is not an https one' };
    if (!sha256) return { problem: 'it gives an address without the sha256 of the pack there' };
    return { request: { packSlug: new URL(packSlug).href, sourceKind: 'url', ...pin } };
  }
  if (!GITHUB_SLUG.test(packSlug)) return { problem: `"${packSlug}" is not an owner/repo` };
  return { request: { packSlug, sourceKind: 'github', ...pin } };
}

/** The one call a window makes when the platform hands it an install link: opens the Packs surface on what it asks */
export function installFromProtocol(params: Record<string, string>): void {
  const link = readInstallLink(params);
  untypedOpenSurface(
    HOST.packs,
    'problem' in link ? { type: 'UI.INSTALL_LINK_REFUSED', problem: link.problem } : { type: 'UI.REVIEW_INSTALL', request: link.request },
  );
}
