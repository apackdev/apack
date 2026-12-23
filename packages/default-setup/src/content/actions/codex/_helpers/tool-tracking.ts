/** The tools a turn uses: each one's row in its message, and the files they changed */

import type { CodexFileChange, CodexItem } from '#features/code/be/services/codex/types.ts';
import type { TurnMessage } from './turn-message.ts';

export type ToolTracking = ReturnType<typeof createToolTracking>;

/** One of a turn's items that is a tool it uses */
type ToolItem = Exclude<CodexItem, { type: 'agentMessage' | 'plan' }>;

const mcpToolName = (item: { server: string; tool: string }) => `${item.server}/${item.tool}`;

/** The files a change is of: a moved one is two, where it was and where it went */
const filesIn = (changes: CodexFileChange[]) =>
  changes.flatMap(({ path, kind }) => (kind.type === 'update' && kind.move_path ? [path, kind.move_path] : [path]));

/** What a tool gave, short enough for its row */
const preview = (output: string) => (output.length > 120 ? `${output.slice(0, 117)}…` : output);

export function createToolTracking(message: TurnMessage) {
  const mutatedPaths = new Set<string>();
  const writtenPaths = new Set<string>();
  const recentTools: Array<{ name: string; summary: string; at: number }> = [];
  /** The files each change is of, from its start on: a request to approve one names the item and not the files */
  const changing = new Map<string, string[]>();
  let callCount = 0;
  let failed = false;

  const start = (item: ToolItem, entry: { tool: string; summary: string; details?: { input?: unknown } }) => {
    callCount++;
    message.pauseForTool();
    message.toolActivity.append({ id: item.id, status: 'running', ...entry });
  };
  /** A tool is done with: how its row reads, and that it was used */
  const end = (item: ToolItem, ok: boolean, name: string, summary: string, gave: { output?: string; error?: string } = {}) => {
    const shown = (gave.error ?? gave.output ?? '').trim();
    message.toolActivity.update(item.id, {
      summary,
      status: ok ? 'ok' : item.status === 'declined' ? 'denied' : 'error',
      ...(shown && { outputSummary: preview(shown), details: gave }),
    });
    recentTools.push({ name, summary, at: Date.now() });
  };

  return {
    get callCount() {
      return callCount;
    },
    /** Whether a command or a change of files failed. A tool of an MCP server that did is the model's to deal with */
    get failed() {
      return failed;
    },
    get mutatedPaths() {
      return [...mutatedPaths];
    },
    /** The ones of them a change of files did change: one that was declined, or failed, wrote nothing */
    get writtenPaths() {
      return [...writtenPaths];
    },
    get recentTools() {
      return recentTools.slice(-5);
    },
    /** The files a change of files is of, by its item's id */
    filesOf: (itemId: string) => changing.get(itemId) ?? [],

    started(item: CodexItem) {
      switch (item.type) {
        case 'commandExecution':
          start(item, { tool: 'command', summary: item.command, details: { input: { command: item.command, cwd: item.cwd } } });
          return;
        case 'fileChange':
          changing.set(item.id, filesIn(item.changes));
          start(item, { tool: 'file_change', summary: summaryOf(item.changes) });
          return;
        case 'mcpToolCall':
          start(item, { tool: mcpToolName(item), summary: item.tool, details: { input: item.arguments } });
          return;
      }
    },

    completed(item: ToolItem) {
      const completed = item.status === 'completed';
      switch (item.type) {
        case 'commandExecution': {
          const ok = completed && !item.exitCode;
          if (!ok) failed = true;
          end(item, ok, 'command', item.command, { output: item.aggregatedOutput ?? '' });
          return;
        }
        case 'fileChange': {
          const files = filesIn(item.changes);
          for (const file of files) mutatedPaths.add(file);
          if (completed) for (const file of files) writtenPaths.add(file);
          else failed = true;
          end(item, completed, 'file_change', summaryOf(item.changes));
          return;
        }
        case 'mcpToolCall':
          end(item, completed, mcpToolName(item), item.tool, item.error ? { error: item.error.message } : {});
          return;
      }
    },
  };
}

/** What a change of files does to each, in one line */
function summaryOf(changes: CodexFileChange[]): string {
  return (
    changes
      .map(({ path, kind }) => (kind.type === 'update' && kind.move_path ? `move: ${path} to ${kind.move_path}` : `${kind.type}: ${path}`))
      .join(', ') || 'File changes'
  );
}
