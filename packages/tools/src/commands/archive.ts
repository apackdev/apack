import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseFlag } from './add/write.ts';
import { findPackRoot, sdkVersion } from '../utils.ts';
import { createPackArchive, readPackIntegrity, stagePack, type PackArchive, type PackIntegrity } from '@apackdev/host/packs';
import { assertPackBuildCurrent } from '@apackdev/host/build/pack-receipt';
import { holdPackBuildLock } from '../build/build-lock.ts';

const HELP = `
Usage: apack pack export [--out <dir>]

Export the built pack as an installable <id>-<version>.tgz, with the
.tgz.sha256 and .tgz.integrity.json that a release attaches beside it.
Run "apack pack build" first ("apack pack build --release" for
publishable output).

Options:
  --out <dir>   Output directory (default: .apack/archives)
`.trim();

export function gitProvenance(root: string): PackIntegrity['provenance'] | undefined {
  const git = (...args: string[]) => {
    try {
      return (
        execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
          .toString()
          .trim() || undefined
      );
    } catch {
      return undefined;
    }
  };
  const commit = git('rev-parse', 'HEAD');
  if (!commit) return undefined;
  // An https remote can carry credentials (https://user:token@host/…); never publish them
  return { commit, repo: git('remote', 'get-url', 'origin')?.replace(/^(\w+:\/\/)[^@/]+@/, '$1') };
}

export interface PackResult extends PackArchive {
  readonly integrity: PackIntegrity;
}

export async function buildPackArchive(root: string, outDir = path.join(root, '.apack', 'archives')): Promise<PackResult> {
  // Held until the archive is made: a build that finished in between would leave it holding files of two builds
  using _lock = await holdPackBuildLock(root, {
    what: 'apack pack export',
    onWait: (holder) => console.log(`Waiting for ${holder} to finish...`),
  });
  assertPackBuildCurrent(root);
  const stageDir = path.join(root, '.apack', 'staged', readPackIntegrity(path.join(root, 'dist')).id);
  const integrity = stagePack(root, stageDir, { sdkVersion: sdkVersion(), provenance: gitProvenance(root) });
  using cleanup = new DisposableStack();
  const temporary = fs.mkdtempSync(path.join(root, '.apack', 'archive-'));
  cleanup.defer(() => fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5 }));
  const archive = await createPackArchive(stageDir, temporary);
  fs.mkdirSync(outDir, { recursive: true });
  const placed = (made: string) => {
    const file = path.join(outDir, path.basename(made));
    fs.copyFileSync(made, file);
    return file;
  };
  return {
    file: placed(archive.file),
    checksumFile: placed(archive.checksumFile),
    integrityFile: placed(archive.integrityFile),
    sha256: archive.sha256,
    integrity,
  };
}

export async function exportPack(args: string[]) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(HELP);
    return;
  }
  const root = findPackRoot(process.cwd());
  const out = parseFlag(args, '--out');
  const outDir = out ? path.resolve(out) : undefined;

  const result = await buildPackArchive(root, outDir);
  const show = (p: string) => {
    const rel = path.relative(process.cwd(), p);
    return rel.startsWith('..') ? p : rel;
  };
  const sizeKB = (fs.statSync(result.file).size / 1024).toFixed(1);
  const fileCount = Object.keys(result.integrity.files).length;

  console.log(`Packed ${show(result.file)} (${sizeKB} KB, ${fileCount} files)`);
  console.log(`  sha256: ${result.sha256}`);
  console.log(`  checksum: ${show(result.checksumFile)}`);
  console.log(`  integrity: ${show(result.integrityFile)}`);
}
