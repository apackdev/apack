/**
 * CC: Dir Ops — handles directory-related cc- commands (add-dir, set-dir).
 *
 * Shared helpers: parseDirPath, shortenPath
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { EntityId, Services } from '#generated/services.ts';
import { getClaudeState, persistClaudeState, setProjectDirectory } from './_helpers/thread-context.ts';
import { commandArgs, type CommandParams, type CommandReply } from '../_helpers/slash-command.ts';
import { messageOf } from '../_helpers/error-message.ts';

export const meta: ActionMeta = {
  label: 'CC: Dir Ops',
  description: 'Dispatcher for directory cc- commands (add-dir, set-dir)',
  category: 'claude-code',
  input: {
    command: { type: 'string', required: true },
    text: { type: 'string', required: false },
    threadId: { type: 'string', required: false },
    references: { type: 'object', required: false },
  },
};

type Handler = (
  args: string[],
  services: Services,
  threadId?: EntityId,
) => Promise<CommandReply>;

/** Rejoin args (split by dispatcher) into a single path, stripping flags and trailing slashes. */
function parseDirPath(args: string[]): string {
  return args.filter(a => !a.startsWith('--')).join(' ').replace(/\/+$/, '');
}

/** Shorten a path to at most the last 2 segments for display. */
function shortenPath(p: string): string {
  const s = p.split('/').filter(Boolean);
  return s.length <= 2 ? p : `…/${s.slice(-2).join('/')}`;
}

const handlers: Record<string, Handler> = {
  'add-dir': handleAddDir,
  'set-dir': handleSetDir,
};

export async function action(
  params: CommandParams,
  services: Services,
) {
  const { command, text, threadId } = params;
  const name = command.replace(/^cc-/, '');
  const args = commandArgs(text);

  const handler = handlers[name];
  let result: CommandReply;

  if (handler) {
    try {
      result = await handler(args, services, threadId);
    } catch (error) {
      result = { text: `cc-${name} failed: ${messageOf(error)}` };
    }
  } else {
    result = { text: `Unknown dir command: cc-${name}` };
  }

  if (threadId && !result.skipMessage) {
    services.chat.sendBlockMessage({ threadId, text: result.text, blocks: [] });
  }

  return { success: !!handler, command: `cc-${name}`, text: result.text, data: result.data };
}

// ── Handlers ────────────────────────────────────────────────────────

async function handleAddDir(
  args: string[],
  services: Services,
  threadId?: EntityId,
): Promise<CommandReply> {
  if (!args.length) return { text: 'Usage: /cc-add-dir <path> [--remember]' };

  const remember = args.includes('--remember');
  const dirPath = parseDirPath(args);
  if (!dirPath) return { text: 'Usage: /cc-add-dir <path> [--remember]' };

  if (threadId) {
    const state = getClaudeState(services, threadId);
    const existing = state?.additionalDirs ?? [];
    if (!existing.includes(dirPath)) {
      persistClaudeState(services, threadId, {
        additionalDirs: [...existing, dirPath],
      });
    }
  }

  if (remember) {
    const settings = await services.cli.claudeCode.readSettings();
    const perms = settings.permissions ?? {};
    const dirs: string[] = perms.additionalDirectories ?? [];
    if (!dirs.includes(dirPath)) {
      perms.additionalDirectories = [...dirs, dirPath];
      settings.permissions = perms;
      await services.cli.claudeCode.writeSettings(settings);
    }
  }

  const suffix = remember ? ' (remembered across sessions)' : ' (this session only)';
  return { text: `Added directory: ${dirPath}${suffix}` };
}

async function handleSetDir(
  args: string[],
  services: Services,
  threadId?: EntityId,
): Promise<CommandReply> {
  const dirPath = parseDirPath(args);
  if (!dirPath) return { text: 'Usage: /cc-set-dir <path>' };

  setProjectDirectory(services, dirPath);

  if (threadId) {
    const state = getClaudeState(services, threadId);
    if (state?.sessionId) {
      const topic = `New session — ${shortenPath(dirPath)}`;
      const { id: newThreadId } = services.chat.createThread({
        topic,
        instructions: '',
      });
      services.chat.showThread(newThreadId);
      return { text: `Working directory set to: ${dirPath} (new thread created)` };
    }
  }

  return { text: `Working directory set to: ${dirPath}` };
}
