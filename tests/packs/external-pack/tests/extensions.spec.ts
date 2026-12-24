// What a pack other than the shipped one gets out of what it adds to the app: scripts, flows, a step, an artifact and a
// block. Few packs beside this one add a step, so a fault in how one is registered shows here first.
import { describe, expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import { getFlowEvents, getShippedFlows, getShippedScripts, getShippedSteps } from '@apackdev/sdk/framework';
import { artifactRegistry } from '@apackdev/sdk/artifacts';
import { blockRegistry } from '@apackdev/sdk/blocks';
import { scriptServices } from '@apackdev/sdk/services';
import { memoQueries } from '../src/features/memos/be/repository.ts';

describe('what a pack adds to flows', () => {
  it('is there by the name that others know it by', () => {
    expect([...getShippedSteps().keys()]).toContain('e2e-fixture/stamp');
    expect([...getShippedScripts().keys()]).toContain('e2e-fixture/add-memo');
    expect([...getShippedFlows().keys()]).toContain('e2e-fixture/stamp');
    expect([...getFlowEvents().keys()]).toContain('memo.added');
  });

  it('has a step do its work with the pack’s own code', async () => {
    await startApp({ systems: ['memos'] });
    const { run } = getShippedSteps().get('e2e-fixture/stamp')!;
    const log = scriptServices({ from: 'e2e-fixture', via: 'step:stamp' }).logger;
    const answer = await run({
      params: { note: 'by a flow' },
      services: scriptServices({ from: 'e2e-fixture', via: 'step:stamp' }),
      signal: new AbortController().signal,
      progress: () => {},
      log,
    } as Parameters<typeof run>[0]);
    expect(memoQueries.all()).toMatchObject([{ id: (answer as { id: string }).id, text: 'by a flow' }]);
  });
});

describe("a pack's declared artifacts and blocks", () => {
  it('are registered by type', () => {
    expect(artifactRegistry.has('stamp')).toBe(true);
    expect(blockRegistry.has('stamp')).toBe(true);
  });
});
