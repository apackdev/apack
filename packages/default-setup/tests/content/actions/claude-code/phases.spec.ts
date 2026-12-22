// A phase is matched by its id: what the window sends, and what a turn does with it, whatever the phase is called
import { expect, it } from 'vitest';
import { vi } from 'vitest';
import { claudeThread, sendToClaude, standInClaude } from '../_support/stand-in-claude.ts';

it("runs a turn in the CLI's plan mode in the plan phase, with the plan phase's tips", async () => {
  const claude = standInClaude();
  await sendToClaude(claudeThread('/work'), 'plan it', { phase: 'plan' });

  expect(claude.turns[0]!.options).toMatchObject({ permissionMode: 'plan', appendSystemPrompt: 'Plan Phase Tips System' });
});

it("runs a turn with the thread's own permissions in the edit phase", async () => {
  const claude = standInClaude();
  await sendToClaude(claudeThread('/work', { permissionMode: 'default' }), 'build it', { phase: 'edit' });

  expect(claude.turns[0]!.options).toMatchObject({ permissionMode: 'default', appendSystemPrompt: 'Edit Phase Tips System' });
});

it('writes a plan file in the plan phase without asking', async () => {
  const claude = standInClaude();
  await sendToClaude(claudeThread('/work', { permissionMode: 'default' }), 'plan it', { phase: 'plan' });
  const input = { file_path: '/home/someone/.claude/plans/a-plan.md', content: 'the plan' };
  claude.turns[0]!.say({ type: 'control_request', request_id: 'r1', request: { subtype: 'can_use_tool', tool_name: 'Write', input } });

  await vi.waitFor(() =>
    expect(claude.turns[0]!.responses).toEqual([{ requestId: 'r1', response: { behavior: 'allow', updatedInput: input } }]),
  );
  claude.turns[0]!.finish();
});
