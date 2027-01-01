// The tools a turn uses, read from its items: each as a row of the reply, and the files they change.
import type { ToolKind } from '#features/threads/entities.ts';
import type { ToolUse, TurnSink } from '../../provider.ts';
import { commandIn } from './command-line.ts';
import type { CodexItem, CommandAction, FileChange, ToolItem } from './protocol.ts';

const TOOLS = new Set<string>(['commandExecution', 'fileChange', 'mcpToolCall'] satisfies ToolItem['type'][]);

export const isTool = (item: CodexItem): item is ToolItem => TOOLS.has(item.type);

export function createToolReader(sink: Pick<TurnSink, 'tool' | 'changed'>) {
  /** The tools that it uses now, by item */
  const running = new Map<string, string>();
  return {
    started(item: ToolItem): void {
      const described = describe(item);
      running.set(item.id, described.tool);
      sink.tool(item.id, { ...described, status: 'running' });
    },
    completed(item: ToolItem): void {
      running.delete(item.id);
      const { durationMs } = item;
      sink.tool(item.id, { ...describe(item), status: statusOf(item), ...(durationMs && { durationMs }) });
      if (item.type === 'fileChange' && item.status === 'completed') sink.changed(filesIn(item.changes));
    },
    /** The item that a tool is used in now, and the last of them where there are several */
    itemOf: (tool: string) => [...running].findLast(([, name]) => name === tool)?.[0],
  };
}

function describe(item: ToolItem): Pick<ToolUse, 'tool' | 'summary' | 'details'> & Partial<Pick<ToolUse, 'kind'>> {
  switch (item.type) {
    case 'commandExecution': {
      const { command, cwd, commandActions, aggregatedOutput: output } = item;
      const details = { input: { command, cwd }, ...(output && { output }) };
      return { tool: 'command', kind: kindOf(commandActions), summary: commandIn(command), details };
    }
    case 'fileChange': {
      const summary = item.changes.map(summaryOf).join(', ') || 'File changes';
      return { tool: 'file_change', kind: 'edit', summary, details: {} };
    }
    case 'mcpToolCall':
      return {
        tool: `${item.server}/${item.tool}`,
        summary: item.tool,
        details: { input: item.arguments, ...(item.error && { error: item.error.message }) },
      };
  }
}

/** What a command does, where all it does is one of these things */
function kindOf(actions: CommandAction[] = []): ToolKind {
  const only = (...types: Array<CommandAction['type']>) => actions.length > 0 && actions.every(({ type }) => types.includes(type));
  if (only('read')) return 'read';
  return only('search', 'listFiles') ? 'search' : 'run';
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
export function filesIn(changes: FileChange[]): string[] {
  return changes.flatMap(({ path, kind }) => (kind.type === 'update' && kind.move_path ? [path, kind.move_path] : [path]));
}
