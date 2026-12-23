// The folder picked for a thread is the one its turn works in, whatever folder the code panel has open
import { expect, it, vi } from 'vitest';
import { mockService } from '@apackdev/testing/harness';
import { services } from '../../_support/script-services.ts';
import type { Services } from '../../../src/replaced/services.ts';
import { settingsOf } from '#generated/settings.ts';
import * as codexTurns from '#features/code/be/services/codex/handle-store.ts';
import { action as pickForClaude } from '../../../src/content/actions/claude-code/handle-directory-select.ts';
import { action as pickForCodex } from '../../../src/content/actions/codex/handle-directory-select.ts';
import { claudeState, claudeThread, sendToClaude, standInClaude } from './_support/stand-in-claude.ts';
import { codexState, codexThread, sendToCodex, standInCodex } from './_support/stand-in-codex.ts';

it("is the picked one for Claude Code's turn", async () => {
  settingsOf('code').set({ path: ['baseDirectory'], value: '/the-code-panel' });
  const claude = standInClaude();
  const threadId = claudeThread('');
  expect((await sendToClaude(threadId, 'a question', { forceDirectoryPicker: true })).result).toMatchObject({ awaitingDirectory: true });

  await pickForClaude(
    { threadId, response: { path: '/picked', toggles: {} }, pendingDirectorySelect: claudeState(threadId).pendingDirectorySelect },
    services,
  );

  expect(claude.turns[0]!.options.cwd).toBe('/picked');
  claude.turns[0]!.finish();
  await vi.waitFor(() => expect(claude.completed()).toHaveLength(1));
});

it("is the picked one for Codex's turn", async () => {
  settingsOf('code').set({ path: ['baseDirectory'], value: '/the-code-panel' });
  standInCodex();
  const opened = vi.fn(async ({ cwd }: { cwd?: string }) => ({ threadId: 'codex-1', cwd, model: 'a-model' }));
  mockService<Services, 'codex'>('codex', {
    ...codexTurns,
    status: 'ready',
    startThread: opened,
    startTurn: async () => ({ turnId: 'turn-1' }),
    registerConsumer: () => {},
    unregisterConsumer: () => {},
  } as never);
  const threadId = codexThread({ cwd: undefined });
  expect(await sendToCodex(threadId, 'a question', { forceDirectoryPicker: true })).toMatchObject({ awaitingDirectory: true });

  await pickForCodex(
    { threadId, response: { path: '/picked', toggles: {} }, pendingDirectorySelect: codexState(threadId).pendingDirectorySelect },
    services,
  );

  expect(opened).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/picked' }));
  expect(codexState(threadId).cwd).toBe('/picked');
  codexTurns.endTurn(threadId);
});
