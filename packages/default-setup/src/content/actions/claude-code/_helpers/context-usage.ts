/** How full a session's context window is, asked of the CLI after a turn and kept on the thread */

import type { Services, EntityId } from '#generated/services.ts';
import { parseContextMarkdown } from './context-parser.ts';
import { getClaudeState, updateClaudeState } from './thread-context.ts';

const CONTEXT_THRESHOLDS = [25, 50, 75, 90];

/**
 * Query /context in a separate non-persisted CLI instance and update the
 * thread context directly when done. Fire-and-forget — never blocks
 * the turn completion flow.
 */
export function refreshContextUsage(
  services: Services,
  threadId: EntityId,
  sessionId: string,
  sessionCwd: string | undefined,
): void {
  (async () => {
    const ctxHandle = await services.cli.claudeCode.query({
      ...(sessionCwd && { cwd: sessionCwd }),
      prompt: '/context',
      resume: sessionId,
      maxTurns: 1,
      permissionMode: 'plan',
      noSessionPersistence: true,
    });
    const ctxResult = await ctxHandle.result;
    const contextUsage = parseContextMarkdown(ctxResult.text || '');
    if (!contextUsage) return;

    // Check which thresholds are newly crossed.
    const prev = getClaudeState(services, threadId as string);
    const alerted: number[] = prev?.alertedThresholds ?? [];
    const pct = contextUsage.percentage;
    const newAlerts = CONTEXT_THRESHOLDS.filter(t => pct >= t && !alerted.includes(t));

    updateClaudeState(services, threadId, (prevContent) => ({
      contextUsage,
      ...(newAlerts.length > 0
        ? { alertedThresholds: [...(prevContent.alertedThresholds ?? []), ...newAlerts] }
        : {}),
    }));

    if (newAlerts.length > 0) {
      const highest = Math.max(...newAlerts);
      const variant = highest >= 90 ? 'error' : highest >= 75 ? 'warning' : 'info';
      const label = highest >= 90 ? 'Context Critical' : 'Context Usage';
      let message = `Context window is ${contextUsage.percentage}% full (${fmtTokens(contextUsage.totalTokens)} / ${fmtTokens(contextUsage.maxTokens)} tokens).`;
      if (highest >= 90) message += ' Consider starting a new session soon.';

      services.chat.sendBlockMessage({
        threadId: threadId as any,
        text: message,
        blocks: [{ type: 'note', props: { content: message, variant, label } }],
        forkable: false,
      });
    }
  })().catch(err => {
    services.logger.debug('/context background query failed (non-critical)', { message: err?.message });
  });
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}
