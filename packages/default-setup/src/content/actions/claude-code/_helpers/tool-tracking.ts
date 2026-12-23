/** The tools a turn uses: each one's row in its message, the files they change, and the thread's recent tools */

import type { Services, EntityId } from '../../../../replaced/services.ts';
import type { ToolProgressLine, ToolUseSummaryLine } from '#features/code/be/services/claude-code/types.ts';
import type { TurnMessage } from './turn-message.ts';
import { updateClaudeState } from './thread-context.ts';

/** Tools whose execution mutates files and should roll up into a diff artifact. */
export const FILE_MUTATION_TOOLS = new Set(['Write', 'Edit', 'NotebookEdit']);

/** A `tool_use` block as the model wrote it, whose input is whatever the tool takes */
export interface ToolUse {
  id?: string;
  name: string;
  input?: Record<string, unknown>;
}

export type ToolTracking = ReturnType<typeof createToolTracking>;

export function createToolTracking(services: Services, threadId: EntityId, message: TurnMessage) {
  const mutatedPaths = new Set<string>();
  /** The file each tool still running was told to change */
  const writing = new Map<string, string>();
  const writtenPaths = new Set<string>();

  return {
    /** The files the turn's tools were told to change, across all its messages */
    get mutatedPaths() {
      return [...mutatedPaths];
    },
    /** The ones of them a tool did change: one that was refused, or failed, wrote nothing */
    get writtenPaths() {
      return [...writtenPaths];
    },

    /** A `tool_use` block: the model called a tool */
    started(block: ToolUse) {
      // The plan it hands over is asked about in a message of its own
      if (block.name === 'ExitPlanMode') return;

      message.finaliseThinking();
      message.writer.flush();
      const summary = block.input ? shortenInput(block.input) : '';
      message.toolActivity.append({
        id: block.id || `tu-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        tool: block.name,
        summary,
        status: 'running',
        details: { input: block.input },
      });
      if (FILE_MUTATION_TOOLS.has(block.name)) {
        const path = block.input?.file_path || block.input?.notebook_path || block.input?.path;
        if (typeof path === 'string') {
          mutatedPaths.add(path);
          if (block.id) writing.set(block.id, path);
        }
      }
      updateClaudeState(services, threadId, (prev) => ({
        recentTools: [...(prev.recentTools ?? []).slice(-2), { name: block.name, summary, at: Date.now() }],
      }));
    },

    /** A `tool_progress` line: how long a tool has been running */
    progressed(line: ToolProgressLine) {
      if (!line.tool_use_id || typeof line.elapsed_time_seconds !== 'number') return;
      message.toolActivity.update(line.tool_use_id, { durationMs: Math.round(line.elapsed_time_seconds * 1000) });
    },

    /** The content of a `user` line, which is where the CLI gives back what its tools answered */
    answered(content: unknown) {
      if (!Array.isArray(content)) return;
      for (const block of content) {
        if (block?.type !== 'tool_result' || typeof block.tool_use_id !== 'string') continue;
        const isError = block.is_error === true;
        const written = writing.get(block.tool_use_id);
        if (written !== undefined && !isError) writtenPaths.add(written);
        writing.delete(block.tool_use_id);
        const text = toolResultText(block.content);
        const shown = isError ? withoutErrorEnvelope(text) : text;
        message.toolActivity.update(block.tool_use_id, {
          status: isError ? 'error' : 'ok',
          outputSummary: (shown.length > 120 ? `${shown.slice(0, 117)}…` : shown) || undefined,
          details: isError ? { error: shown } : { output: shown },
        });
        if (isError) {
          services.logger.warn('tool execution failed', { tool_use_id: block.tool_use_id, preview: shown.slice(0, 200) });
        }
      }
    },

    /** A `tool_use_summary` line: the CLI's one line for the tools before it */
    summarised(line: ToolUseSummaryLine) {
      if (typeof line.summary !== 'string' || !line.summary || !Array.isArray(line.preceding_tool_use_ids)) return;
      for (const id of line.preceding_tool_use_ids) message.toolActivity.update(id, { outputSummary: line.summary });
    },
  };
}

/** Extract primary field from tool input for the inline tool-use note. */
function shortenInput(input: Record<string, unknown>): string {
  const primary = input.path || input.file_path || input.command || input.pattern;
  return typeof primary === 'string' ? primary : Object.keys(input).slice(0, 3).join(', ');
}

/** A `tool_result` block's `content` as plain text */
function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((b) => (b && typeof b === 'object' && 'text' in b ? String((b as { text?: unknown }).text ?? '') : ''))
    .filter(Boolean)
    .join('\n');
}

/** Without the `<tool_use_error>…</tool_use_error>` the CLI wraps around a tool's failure */
function withoutErrorEnvelope(raw: string): string {
  const m = raw.match(/^\s*<tool_use_error>([\s\S]*?)<\/tool_use_error>\s*$/);
  return m ? m[1].trim() : raw.trim();
}
