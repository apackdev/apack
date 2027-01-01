// The tools a turn uses, read from the lines of its conversation: each as a row of the reply, and the files they change.
import { stripVTControlCharacters } from 'node:util';
import type { ToolKind } from '#features/threads/entities.ts';
import type { ToolUse, TurnSink } from '../../provider.ts';
import type { TaskEndLine, ToolProgressLine, ToolSummaryLine, ToolUseBlock, UserLine } from './protocol.ts';

/** What its own tools do. The others have been given to it, or do nothing that a person would count */
const KINDS: ReadonlyMap<string, ToolKind> = new Map([
  ['Read', 'read'],
  ['Write', 'write'],
  ['Edit', 'edit'],
  ['NotebookEdit', 'edit'],
  ['Glob', 'search'],
  ['Grep', 'search'],
  ['WebSearch', 'search'],
  ['WebFetch', 'fetch'],
  ['Bash', 'run'],
  ['Agent', 'delegate'],
  ['Task', 'delegate'],
]);

/** Those that are given a file have it in one of these fields */
const FILE_FIELDS = ['file_path', 'notebook_path', 'path'];

/** What says most of a tool's call, the first of them it has */
const TELLING_FIELDS = [...FILE_FIELDS, 'command', 'pattern', 'url', 'query', 'description', 'skill', 'name'];

/** The tools by which it asks the user something: what they ask is shown, and not that a tool was used for it */
const QUESTIONS = new Set(['ExitPlanMode', 'AskUserQuestion']);

/** How a tool went that went on in the background */
const WENT = { completed: 'ok', failed: 'error', stopped: 'stopped' } as const satisfies Record<TaskEndLine['status'], ToolUse['status']>;

/** Whether it changes a file */
export function isEdit(tool: string): boolean {
  const kind = KINDS.get(tool);
  return kind === 'write' || kind === 'edit';
}

export type ToolReader = ReturnType<typeof createToolReader>;

export function createToolReader(sink: Pick<TurnSink, 'tool' | 'changed'>) {
  /** The tools that are running, each with the file it was told to change where it is one that does */
  const running = new Map<string, string | undefined>();
  const shown = new Set<string>();
  /** Those it was not allowed: what one of them answers says no more than that */
  const denied = new Set<string>();
  /** Those that go on in the background, and whether one still does: what it answers says no more than that, and is for its model */
  const inBackground = new Map<string, boolean>();

  const show = (id: string | undefined, use: Partial<ToolUse>) => {
    if (id !== undefined && shown.has(id)) sink.tool(id, use);
  };

  return {
    called({ id, name, input = {} }: ToolUseBlock): void {
      if (!id || QUESTIONS.has(name)) return;
      const file = FILE_FIELDS.map((field) => input[field]).find((value) => typeof value === 'string');
      running.set(id, isEdit(name) ? (file as string | undefined) : undefined);
      shown.add(id);
      const kind = KINDS.get(name);
      sink.tool(id, { tool: name, ...(kind && { kind }), summary: summaryOf(input), status: 'running', details: { input } });
    },

    progressed({ tool_use_id: id, elapsed_time_seconds: seconds }: ToolProgressLine): void {
      if (seconds !== undefined) show(id, { durationMs: Math.round(seconds * 1000) });
    },

    /** What the tools answered, which comes on a line of the user's */
    answered({ message }: UserLine): void {
      if (!Array.isArray(message?.content)) return;
      for (const block of message.content) {
        if (block?.type !== 'tool_result' || !block.tool_use_id) continue;
        if (inBackground.has(block.tool_use_id)) continue;
        const file = running.get(block.tool_use_id);
        running.delete(block.tool_use_id);
        const said = textOf(block.content);
        const failed = denied.has(block.tool_use_id) ? 'denied' : 'error';
        if (block.is_error) show(block.tool_use_id, { status: failed, details: { error: withoutEnvelope(said) } });
        else show(block.tool_use_id, { status: 'ok', details: { output: said } });
        if (file && !block.is_error) sink.changed([file]);
      }
    },

    /** One goes on in the background, until it is said to be over (`finished`) */
    goesOn(id: string | undefined): void {
      if (id !== undefined) inBackground.set(id, true);
    },

    finished({ tool_use_id: id, status, summary }: TaskEndLine): void {
      if (id === undefined || !inBackground.has(id)) return;
      inBackground.set(id, false);
      show(id, { status: WENT[status], details: status === 'failed' ? { error: summary } : { output: summary } });
    },

    /** Its program is gone, and with it what still went on in the background */
    gone(): void {
      for (const [id, goesOn] of inBackground) if (goesOn) show(id, { status: 'stopped' });
    },

    /** One is not allowed, and `why` where that is said */
    denied(id: string | undefined, why?: string): void {
      if (id !== undefined) denied.add(id);
      show(id, { status: 'denied', ...(why && { outputSummary: inPlain(why) }) });
    },

    summarised({ summary, preceding_tool_use_ids: ids = [] }: ToolSummaryLine): void {
      if (summary) for (const id of ids) show(id, { outputSummary: summary });
    },
  };
}

/** What a tool is called with, in a line, or else the names of its fields */
export function summaryOf(input: Record<string, unknown>): string {
  const telling = TELLING_FIELDS.map((field) => input[field]).find((value) => typeof value === 'string' && value);
  return (telling as string | undefined) ?? Object.keys(input).slice(0, 3).join(', ');
}

/** The text in a message's content, or in what a tool answered; its other blocks have none */
export function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return (content as Array<{ type?: string; text?: string } | null>)
    .flatMap((block) => (block?.type === 'text' && block.text ? [block.text] : []))
    .join('\n');
}

/** What it says for a terminal, without the colors */
export const inPlain = (text: string): string => stripVTControlCharacters(text).trim();

/** A tool's failure without the tag the CLI puts around it for the model */
function withoutEnvelope(text: string): string {
  return (/^\s*<tool_use_error>([\s\S]*)<\/tool_use_error>\s*$/.exec(text)?.[1] ?? text).trim();
}
