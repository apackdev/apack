// The app and its releases as the specs of updating need them on a Mac: bundles that are signed and say which app they are,
// a script in the place of their program, and what GitHub would have of them.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { appIdOf, PRODUCT_NAMES, type Download, type PublishedAppChannel, type Release } from '../app-releases/index.ts';

export interface MadeUpApp {
  version: string;
  channel?: PublishedAppChannel;
  /**
   * Who signed it, or `null` for nobody. Its signature is a real one, made without a certificate: what stands for the
   * certificate is a word in its `Info.plist`, which its next version has to have as well
   */
  signer?: string | null;
  /** What its program does, a line of shell */
  does?: string;
}

/** Writes an app into `folder` and answers where it is */
export function writeApp(folder: string, { version, channel = 'production', signer = 'apack', does = ':' }: MadeUpApp): string {
  const product = PRODUCT_NAMES[channel];
  const app = path.join(folder, `${product}.app`);
  const contents = path.join(app, 'Contents');
  fs.rmSync(app, { recursive: true, force: true });
  for (const part of ['MacOS', 'Resources']) fs.mkdirSync(path.join(contents, part), { recursive: true });
  fs.writeFileSync(path.join(contents, 'Resources', 'read.txt'), version);
  fs.symlinkSync('read.txt', path.join(contents, 'Resources', 'link.txt'));
  const says = {
    CFBundleIdentifier: appIdOf(channel),
    CFBundleExecutable: product,
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: version,
    SignedBy: signer ?? '',
  };
  const entries = Object.entries(says).map(([key, value]) => `<key>${key}</key><string>${value}</string>`);
  fs.writeFileSync(path.join(contents, 'Info.plist'), `<?xml version="1.0"?><plist version="1.0"><dict>${entries.join('')}</dict></plist>`);
  fs.writeFileSync(path.join(contents, 'MacOS', product), `#!/bin/sh\n${does}\n`, { mode: 0o755 });
  if (signer !== null) {
    const requirement = `designated => identifier "${appIdOf(channel)}" and info[SignedBy] = "${signer}"`;
    execFileSync('codesign', ['--sign', '-', `-r=${requirement}`, app], { stdio: 'pipe' });
  }
  return app;
}

/**
 * Writes a release of an app into `folder`, which is where its files are had from: `downloadFrom(folder)`, or a server of
 * them at `address`. Answers it as GitHub lists it
 */
export function writeRelease(
  folder: string,
  { tag, address = 'https://releases.test', ...app }: MadeUpApp & { tag?: string; address?: string },
): Release {
  const { version, channel = 'production' } = app;
  const name = `${PRODUCT_NAMES[channel].replaceAll(' ', '-')}-${version}-mac-arm64.zip`;
  const zip = path.join(folder, name);
  const made = fs.mkdtempSync(path.join(folder, 'app-'));
  execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', writeApp(made, app), zip]);
  fs.rmSync(made, { recursive: true });
  fs.writeFileSync(`${zip}.sha256`, `${createHash('sha256').update(fs.readFileSync(zip)).digest('hex')}  ${name}\n`);
  const asset = (file: string) => ({
    name: file,
    browser_download_url: `${address}/${file}`,
    size: fs.statSync(path.join(folder, file)).size,
  });
  return { tag_name: tag ?? `v${version}`, draft: false, prerelease: channel === 'beta', assets: [asset(name), asset(`${name}.sha256`)] };
}

/** Has the files of a release from the folder it was written into */
export const downloadFrom =
  (folder: string): Download =>
  async (url) =>
    fs.createReadStream(path.join(folder, path.basename(new URL(url).pathname)));
