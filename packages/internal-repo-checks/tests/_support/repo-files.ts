import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { population } from '@apackdev/sdk/testing';
import { treePaths } from '../../../../scripts/lib/runner.ts';

/**
 * The files of the repository, or those of them that `is` holds for: the working tree as it would be committed, and not
 * what git's index holds. The index still has a file that was deleted and not staged, which a check would open and fail
 * on, and has none that was written and not staged, which every check would pass over
 */
export const repoFiles = (is: (file: string) => boolean = () => true): readonly string[] =>
  population('files of the repository', treePaths(REPO_ROOT).filter(is));
