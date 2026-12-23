import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetTestData } from '@apackdev/testing/harness';
import { commitSystem } from '#features/code/be/features/commit.ts';
import { registerRepository, unregisterRepository, type AppGitRepository } from '#features/code/be/services/app-git-repository.ts';
import { featureSettings } from '#generated/settings.ts';
import { startInstrumentedSystem } from '../../../_support/instrumented-system.ts';

afterEach(() => {
  vi.restoreAllMocks();
  resetTestData();
});

describe('trusting a repository', () => {
  it('is written in one step, and still is when the window that asked has gone', async () => {
    const repoPath = '/tmp/pr5-trusted-repo';
    let releaseReadTrust!: () => void;
    const readTrustGate = new Promise<void>((resolve) => {
      releaseReadTrust = resolve;
    });
    const fakeRepo = {
      readTrust: async () => {
        await readTrustGate;
        return { repository: repoPath, trusted: false, asks: [] };
      },
      fetchIfDue: async () => false,
      whenFetchDue: () => null,
      checkStatus: async () => ({ changed: { workingTree: false, history: false, refs: false } }),
    };

    const repoHandle = registerRepository(fakeRepo as unknown as AppGitRepository);
    const commit = startInstrumentedSystem('default-setup/code/commit', commitSystem, {
      baseDirectory: repoPath,
      gitRepository: repoHandle,
      githubRuntime: null,
    });
    try {
      const trustWritesInTx: boolean[] = [];
      const origSet = featureSettings.forFeature('code').set.bind(featureSettings.forFeature('code'));
      vi.spyOn(featureSettings, 'forFeature').mockReturnValue({
        ...featureSettings.forFeature('code'),
        set: (input: Parameters<typeof origSet>[0]) => {
          trustWritesInTx.push(commit.inTransaction());
          return origSet(input);
        },
      } as never);

      const { cancel } = commit.askCancellable('commit.TRUST_REPOSITORY', { repository: repoPath });
      cancel();
      releaseReadTrust();

      await vi.waitFor(() => expect(trustWritesInTx).toEqual([true]));
      expect(featureSettings.forFeature('code').get().trustedRepositories).toContain(repoPath);
      expect(commit.defects).toEqual([]);
    } finally {
      commit.stop();
      unregisterRepository(repoHandle);
    }
  });
});
