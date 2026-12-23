// The tools a turn uses, read from its items: each as a row of the reply, and the files they change.
import type { ToolUse, TurnSink } from '../../provider.ts';
import type { CodexItem, FileChange, ToolItem } from './protocol.ts';

const TOOLS = new Set<string>(['commandExecution', 'fileChange', 'mcpToolCall'] satisfies ToolItem['type'][]);

export const isTool = (item: CodexItem): item is ToolItem => TOOLS.has(item.type);

export function createToolReader(sink: Pick<TurnSink, 'tool' | 'changed'>) {
  /** The files each change is of, by its item: what asks for it to be allowed names the item alone */
  const changing = new Map<string, string[]>();

  return {
    started(item: ToolItem): void {
      if (item.type === 'fileChange') changing.set(item.id, filesIn(item.changes));
      sink.tool(item.id, { ...describe(item), status: 'running' });
    },
    completed(item: ToolItem): void {
      const { durationMs } = item;
      sink.tool(item.id, { ...describe(item), status: statusOf(item), ...(durationMs && { durationMs }) });
      if (item.type === 'fileChange' && item.status === 'completed') sink.changed(filesIn(item.changes));
    },
    filesOf: (itemId: string) => changing.get(itemId) ?? [],
  };
}

function describe(item: ToolItem): Pick<ToolUse, 'tool' | 'summary' | 'details'> {
  switch (item.type) {
    case 'commandExecution': {
      const { command, cwd, aggregatedOutput: output } = item;
      return { tool: 'command', summary: command, details: { input: { command, cwd }, ...(output && { output }) } };
    }
    case 'fileChange':
      return { tool: 'file_change', summary: item.changes.map(summaryOf).join(', ') || 'File changes', details: {} };
    case 'mcpToolCall':
      return {
        tool: `${item.server}/${item.tool}`,
        summary: item.tool,
        details: { input: item.arguments, ...(item.error && { error: item.error.message }) },
      };
  }
}

function statusOf(item: ToolItem): ToolUse['status'] {
  if (item.status === 'declined') return 'denied';
  const failed = item.type === 'commandExecution' && !!item.exitCode;
  return item.status === 'completed' && !failed ? 'ok' : 'error';
}

function summaryOf({ path, kind }: FileChange): string {
  return kind.type === 'update' && kind.move_path ? `move: ${path} to ${kind.move_path}` : `${kind.type}: ${path}`;
}

/** The files a change is of: one that was moved is two, where it was and where it went */
function filesIn(changes: FileChange[]): string[] {
  return changes.flatMap(({ path, kind }) => (kind.type === 'update' && kind.move_path ? [path, kind.move_path] : [path]));
}
