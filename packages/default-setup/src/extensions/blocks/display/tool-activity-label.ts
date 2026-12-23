/** What a tool-activity block says its tools are doing, from the entries it lists: nothing stores it. */

export interface ToolActivityEntry {
  id: string;
  tool: string;
  summary: string;
  status: 'running' | 'ok' | 'denied' | 'error';
  durationMs?: number;
  outputSummary?: string;
  details?: { input?: unknown; output?: string; error?: string };
}

function presentVerb(tool: string): string {
  switch (tool) {
    case 'Read':
      return 'Reading';
    case 'Write':
      return 'Writing';
    case 'Edit':
      return 'Editing';
    case 'Glob':
    case 'Grep':
      return 'Searching';
    case 'Bash':
      return 'Running';
    case 'WebFetch':
      return 'Fetching';
    case 'WebSearch':
      return 'Searching';
    case 'Task':
      return 'Delegating';
    case 'NotebookEdit':
      return 'Editing';
    default:
      return 'Running';
  }
}

function pastVerb(tool: string): string {
  switch (tool) {
    case 'Read':
      return 'Read';
    case 'Write':
      return 'Wrote';
    case 'Edit':
      return 'Edited';
    case 'Glob':
    case 'Grep':
      return 'Searched';
    case 'Bash':
      return 'Ran';
    case 'WebFetch':
      return 'Fetched';
    case 'WebSearch':
      return 'Searched';
    case 'Task':
      return 'Delegated';
    case 'NotebookEdit':
      return 'Edited';
    default:
      return 'Ran';
  }
}

function noun(tool: string, n: number): string {
  const plural = n !== 1;
  switch (tool) {
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'NotebookEdit':
      return plural ? 'files' : 'file';
    case 'Glob':
    case 'Grep':
    case 'WebSearch':
      return plural ? 'searches' : 'search';
    case 'Bash':
      return plural ? 'commands' : 'command';
    case 'WebFetch':
      return plural ? 'pages' : 'page';
    case 'Task':
      return plural ? 'tasks' : 'task';
    default:
      return plural ? 'tools' : 'tool';
  }
}

function groupByTool(entries: ToolActivityEntry[]): Array<{ tool: string; count: number }> {
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.tool, (counts.get(e.tool) ?? 0) + 1);
  return Array.from(counts.entries()).map(([tool, count]) => ({ tool, count }));
}

export function computeLabel(entries: ToolActivityEntry[], state: 'streaming' | 'done' | 'error', phase?: string): string {
  const streamingLabel = phase === 'plan' ? 'Planning' : 'Working';
  if (entries.length === 0) {
    return state === 'streaming' ? streamingLabel : 'No activity';
  }

  const running = entries.filter((e) => e.status === 'running');
  const errored = entries.filter((e) => e.status === 'error');
  const groups = groupByTool(entries);

  if (state === 'done' || state === 'error') {
    if (groups.length === 1) {
      const { tool, count } = groups[0];
      const verb = pastVerb(tool);
      const n = noun(tool, count);
      const errSuffix = errored.length > 0 ? ` · ${errored.length} error${errored.length === 1 ? '' : 's'}` : '';
      return `${verb} ${count} ${n}${errSuffix}`;
    }
    if (groups.length === 2) {
      const [a, b] = groups;
      const aPart = `${pastVerb(a.tool)} ${a.count} ${noun(a.tool, a.count)}`;
      const bPart = `${pastVerb(b.tool).toLowerCase()} ${b.count} ${noun(b.tool, b.count)}`;
      const errSuffix = errored.length > 0 ? ` · ${errored.length} error${errored.length === 1 ? '' : 's'}` : '';
      return `${aPart}, ${bPart}${errSuffix}`;
    }
    const total = entries.length;
    const errSuffix = errored.length > 0 ? ` · ${errored.length} error${errored.length === 1 ? '' : 's'}` : '';
    return `Ran ${total} tools${errSuffix}`;
  }

  if (running.length === 1 && running[0].tool === 'Bash') {
    const bash = running[0];
    const secs = bash.durationMs ? Math.round(bash.durationMs / 1000) : 0;
    const dur = secs >= 5 ? ` (${secs}s)` : '';
    return `Running bash${dur}`;
  }

  if (groups.length === 1) {
    const { tool, count } = groups[0];
    return `${presentVerb(tool)} ${count} ${noun(tool, count)}`;
  }

  return streamingLabel;
}
