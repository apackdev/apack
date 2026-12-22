// A real repository for an agent's turn to work in, made for one test and removed after it
import { onTestFinished } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { EARS, query } from '#generated/ears.ts';
import type { EntityId } from '#generated/services.ts';
import type { DiffArtifactContent } from '#features/threads/be/types.ts';

export interface RepositoryFolder {
  directory: string;
  write(name: string, content: string): void;
  remove(name: string): void;
  /** A file's text; nothing where there is none */
  read(name: string): string | undefined;
  git(...args: string[]): Promise<unknown>;
}

/** The files of a folder, as an agent's tools and its shell would write them */
export function folderAt(directory: string): RepositoryFolder {
  const file = (name: string) => path.join(directory, name);
  return {
    directory,
    write: (name, content) => fs.writeFileSync(file(name), content),
    remove: (name) => fs.rmSync(file(name)),
    read: (name) => (fs.existsSync(file(name)) ? fs.readFileSync(file(name), 'utf8') : undefined),
    git: (...args) =>
      execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: directory }),
  };
}

/** A repository holding `a.txt` and `b.txt`, committed */
export async function repositoryFolder(): Promise<RepositoryFolder> {
  // Under a folder of its own, where a worktree of it can be made beside it
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-turn-')));
  onTestFinished(() => fs.rmSync(parent, { recursive: true, force: true }));
  const folder = folderAt(path.join(parent, 'repository'));
  fs.mkdirSync(folder.directory);
  await folder.git('init', '--quiet', '--initial-branch=main');
  for (const name of ['a.txt', 'b.txt']) folder.write(name, 'committed\n');
  await folder.git('add', '.');
  await folder.git('commit', '--quiet', '-m', 'first');
  return folder;
}

/** The thread's diff artifacts, oldest first */
export const diffsOf = (threadId: EntityId): { id: EntityId; content: DiffArtifactContent }[] =>
  query
    .ids(threadId)
    .out(EARS.RelKind.HAS, EARS.Entity.Artifact)
    .pick(['artifactType', 'content'] as const)
    .filter(({ artifactType }) => artifactType === 'diff')
    .map(({ id, content }) => ({ id: id as EntityId, content: content as DiffArtifactContent }));

/** What each file's patch adds and takes away, by the file's path */
export const linesOf = ({ files }: DiffArtifactContent) =>
  Object.fromEntries(files.map((file) => [file.path, file.patch.split('\n').filter((line) => /^[+-](?![+-]{2})/.test(line))]));
