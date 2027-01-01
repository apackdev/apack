// What Claude Code may do without asking, in the rules it has for that: `Tool`, or `Tool(what for)`. The app keeps those the
// user allowed for a thread, and gives them to each process it starts.
import { sep } from 'node:path';
import { realPathOf } from '#features/code/be/utils/real-path.ts';
import type { Grants } from '../../types.ts';
import type { PermissionRule, PermissionUpdate, ToolRequest } from './protocol.ts';

/**
 * What the program would not ask about again if it were allowed, as it says with what it asks: rules and folders, to hold for
 * the thread. The mode it suggests as well is for the user to set, and nothing is written in its own settings
 */
export function offeredWith({
  permission_suggestions: suggested = [],
  suppress_always_allow_rule: isOnce,
}: ToolRequest): PermissionUpdate[] {
  if (isOnce) return [];
  return suggested
    .filter((update) => update.type === 'addDirectories' || (update.type === 'addRules' && update.behavior === 'allow'))
    .map((update) => ({ ...update, destination: 'session' }));
}

/** The same as the app keeps it */
export function grantsIn(updates: PermissionUpdate[]): Grants {
  return {
    allowedTools: updates.flatMap((update) => ('rules' in update ? update.rules.map(inWords) : [])),
    addDirs: updates.flatMap((update) => ('directories' in update ? update.directories : [])),
  };
}

/** A rule as it is read from a text: with a backslash before each sign that would end it, or be taken for such a backslash */
const ruleFor = (tool: string, what: string) => `${tool}(${what.replace(/[\\()]/g, '\\$&')})`;

const inWords = ({ toolName, ruleContent }: PermissionRule) => (ruleContent === undefined ? toolName : ruleFor(toolName, ruleContent));

/** The rules by which it reads a file, wherever that is. Where links lead to it, the path without them is to be allowed too */
export const rulesToRead = async (file: string): Promise<string[]> =>
  [...new Set([file, await realPathOf(file)])].map((path) => ruleFor('Read', `/${asPattern(path)}`));

/** A path as its rules have one: from the top of a disk, `C:\a` as `/c/a`, and with nothing in it that a pattern has a use for */
function asPattern(path: string): string {
  const fromTop = sep === '/' ? path : path.replace(/^([a-z]):/i, (_, drive: string) => `/${drive.toLowerCase()}`).replaceAll(sep, '/');
  return fromTop.replace(/[\\*?[\]]/g, '\\$&');
}
