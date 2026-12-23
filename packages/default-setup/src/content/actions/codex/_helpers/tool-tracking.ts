/** The tools a turn uses: each one's row in its message, and the files they changed */

import type { TurnMessage } from './turn-message.ts';

export type ToolTracking = ReturnType<typeof createToolTracking>;

const mcpToolName = (item: any) => `${item.server || 'mcp'}/${item.tool || '?'}`;

export function createToolTracking(message: TurnMessage) {
  const mutatedPaths = new Set<string>();
  const writtenPaths = new Set<string>();
  const recentTools: Array<{ name: string; summary: string; at: number }> = [];
  /** What each running command has printed so far, which its row shows with the command */
  const running = new Map<string, { output: string; command?: string; cwd?: string }>();
  let callCount = 0;
  let failed = false;

  const start = (item: any, entry: { tool: string; summary: string; details?: { input?: unknown } }) => {
    callCount++;
    message.pauseForTool();
    message.toolActivity.append({ id: item.id, status: 'running', ...entry });
  };
  const used = (name: string, summary: string) => { recentTools.push({ name, summary, at: Date.now() }); };

  return {
    get callCount() { return callCount; },
    /** Whether a command or a change of files failed. A tool of an MCP server that did is the model's to deal with */
    get failed() { return failed; },
    get mutatedPaths() { return [...mutatedPaths]; },
    /** The ones of them a change of files did change: one that was declined, or failed, wrote nothing */
    get writtenPaths() { return [...writtenPaths]; },
    get recentTools() { return recentTools.slice(-5); },

    started(item: any) {
      switch (item.type) {
        case 'commandExecution':
          running.set(item.id, { output: '', command: item.command, cwd: item.cwd });
          start(item, { tool: 'command', summary: item.command || '', details: { input: { command: item.command, cwd: item.cwd } } });
          return;
        case 'fileChange':
          start(item, { tool: 'file_change', summary: 'File changes' });
          return;
        case 'mcpToolCall':
          start(item, { tool: mcpToolName(item), summary: item.tool || '', details: { input: item.arguments } });
          return;
      }
    },

    /** More of what a running command printed */
    printed(itemId: string, text: string) {
      const command = running.get(itemId);
      if (!command) return;
      command.output += text;
      message.toolActivity.update(itemId, {
        details: { input: { command: command.command, cwd: command.cwd }, output: command.output },
      });
    },

    completed(item: any) {
      switch (item.type) {
        case 'commandExecution': {
          running.delete(item.id);
          const ok = item.status === 'completed' && (item.exitCode === 0 || item.exitCode == null);
          if (!ok) failed = true;
          message.toolActivity.update(item.id, {
            status: ok ? 'ok' : 'error',
            details: { input: { command: item.command }, output: item.aggregatedOutput || '' },
          });
          used('command', item.command || '');
          return;
        }
        case 'fileChange': {
          const changes: any[] = item.changes || [];
          // One that moves its file names where to as well
          const paths = changes.flatMap(change => [change.path, change.kind?.move_path]).filter(path => typeof path === 'string');
          for (const path of paths) mutatedPaths.add(path);
          const ok = item.status === 'completed';
          if (ok) for (const path of paths) writtenPaths.add(path);
          else failed = true;
          const summary = changes.map(change => `${change.kind}: ${change.path}`).join(', ') || 'File changes';
          message.toolActivity.update(item.id, { summary, status: ok ? 'ok' : 'error' });
          used('file_change', summary);
          return;
        }
        case 'mcpToolCall':
          message.toolActivity.update(item.id, {
            status: item.status === 'completed' ? 'ok' : 'error',
            ...(item.error ? { details: { output: item.error.message } } : {}),
          });
          used(mcpToolName(item), item.tool || '');
          return;
      }
    },
  };
}
