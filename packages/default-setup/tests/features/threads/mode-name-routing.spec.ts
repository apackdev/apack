import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockService, startApp, type TestApp } from '@apackdev/testing/harness';
import type { Services } from '../../../src/replaced/services.ts';
import { settingsOf } from '#generated/settings.ts';
import { actionLabel, writeDefaultFlows } from '../../_support/flows.ts';
import { phaseTipPromptLabel } from '../../../src/content/actions/claude-code/chat.ts';

/** What a user has who set nothing */
const { chat } = settingsOf('threads').get();

describe('mode name routing', () => {
  it('names the default mode, and the default phase by an id that mode has', () => {
    const mode = chat.modes.find((mode) => mode.name === chat.defaultMode);
    expect(mode?.phases?.map((phase) => phase.id)).toContain(chat.defaultPhase);
  });

  describe('Claude Code user messages, run on the brain', () => {
    let app: TestApp;
    beforeEach(async () => {
      writeDefaultFlows();
      // The chat action would drive the CLI: mocked, so it never starts
      mockService<Services, 'cli'>('cli', { claudeCode: {} } as never);
      mockService<Services, 'chat'>('chat', { updateMessageState: vi.fn(), sendBlockMessage: vi.fn() });
      mockService<Services, 'threads'>('threads', { updateChatState: vi.fn() });
      app = await startApp({ systems: ['brain'] });
    });

    it('routes by mode name', async () => {
      const run = await app.runFlow('Claude Code', {
        event: 'user.message',
        data: { mode: 'Claude Code', threadId: 'Thread-1', text: 'hi' },
      });
      expect(run.steps.map(actionLabel)).toContain('Claude Code Chat');
    });

    it("doesn't route another mode, or the mode's id", async () => {
      for (const mode of ['Codex', 'claude-code']) {
        const run = await app.runFlow('Claude Code', { event: 'user.message', data: { mode, threadId: 'Thread-1', text: 'hi' } });
        expect(run.steps.map(actionLabel)).not.toContain('Claude Code Chat');
      }
    });
  });

  it('has tips for every phase of Claude Code, by its id', () => {
    const phases = chat.modes.find((mode) => mode.id === 'claude-code')!.phases!;
    expect(phases.map((phase) => phaseTipPromptLabel(phase.id))).toEqual(['Plan Phase Tips System', 'Edit Phase Tips System']);
  });
});
