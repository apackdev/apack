import path from 'node:path';
import { PACK_BUILD_STAGING_DIR } from '@apackdev/host/build/pack-workdir';
import { changedPackInputs } from '@apackdev/host/build/pack-inputs';
import { readPackBuild } from '@apackdev/host/packs';
import { replaceDir } from '@apackdev/host/replace-dir';

/** Candidate identity is a publication handoff, not a complete source-freshness receipt. */
export interface PackBuildCandidate {
  /** The authored files the build started from, by content hash (`packInputHashes`) */
  readonly inputs: Readonly<Record<string, string>>;
  readonly revision: string;
  /** Nothing the last build read had changed, so `dist` is this build's output and nothing was staged */
  readonly unchanged?: true;
}

/** Keep candidates on the same filesystem as dist; the build lock lives outside this cleared tree. */
export function buildStagingDir(root: string): string {
  return path.join(root, PACK_BUILD_STAGING_DIR);
}

/** How many changed files a refusal names; a branch switched mid-build can change them all */
const NAMED_CHANGES = 5;

/**
 * Why a build started from `inputs` can't be published now `when`, or undefined while they still are what it read. The
 * files are named because one nobody edited, such as a log, is otherwise only found by watching the folder.
 */
export function packInputsProblem(root: string, inputs: PackBuildCandidate['inputs'], when: string): string | undefined {
  const changed = changedPackInputs(root, inputs);
  if (changed.length === 0) return undefined;
  const more = changed.length > NAMED_CHANGES ? ` and ${changed.length - NAMED_CHANGES} more` : '';
  return `Pack inputs changed ${when}: ${changed.slice(0, NAMED_CHANGES).join(', ')}${more}. Build again; a file something else keeps writing belongs in .apack/ or outside the pack`;
}

/** The caller holds the pack lock and, for public builds, has waited for compiler process closure. */
export function publishPackBuild(root: string, candidate: PackBuildCandidate): void {
  const problem = packInputsProblem(root, candidate.inputs, 'before publication');
  if (problem) throw new Error(problem);
  const dist = path.join(root, 'dist');
  const output = `${path.relative(process.cwd(), dist)}/`;
  if (candidate.unchanged) {
    if (readPackBuild(dist).revision !== candidate.revision)
      throw new Error('The build changed while its inputs were checked; build again');
    console.log(`\nOutput: ${output} is up to date (use --force to build it again)`);
    return;
  }
  const staged = buildStagingDir(root);
  if (readPackBuild(staged).revision !== candidate.revision) throw new Error('Build candidate changed before publication');
  replaceDir(staged, dist);
  console.log(`\nOutput: ${output}`);
}

const MESSAGE = 'apack:build-candidate';
export function readPackBuildCandidate(message: unknown): PackBuildCandidate | undefined {
  if (!message || typeof message !== 'object') return;
  const value = message as Record<string, unknown>;
  if (value.type !== MESSAGE) return;
  const hash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const inputs = value.inputs;
  if (
    !hash(value.revision)
    || !inputs
    || typeof inputs !== 'object'
    || Array.isArray(inputs)
    || !Object.values(inputs).every(hash)
    || (value.unchanged !== undefined && value.unchanged !== true)
  ) {
    throw new Error('Build worker reported an invalid candidate');
  }
  return { inputs: inputs as Record<string, string>, revision: value.revision, ...(value.unchanged && { unchanged: true }) };
}

export async function reportPackBuildCandidate(candidate: PackBuildCandidate): Promise<void> {
  if (!process.send || !process.connected) throw new Error('Build candidate requires its parent IPC channel');
  await new Promise<void>((resolve, reject) =>
    process.send!({ type: MESSAGE, ...candidate }, (error: Error | null) => (error ? reject(error) : resolve())),
  );
}
