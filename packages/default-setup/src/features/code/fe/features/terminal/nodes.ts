// The rows of the list of terminals, made of what the window knows of each
import type { Read } from '@apackdev/state';
import { isEqual } from '@apackdev/sdk/utils/pure';
import type { TreeNode } from '@apackdev/ui/design/Tree';
import { nameOfTerminal } from '#features/terminal/terminal-name.ts';
import { lastNameOf } from '../../utils/file-paths.ts';
import type { TerminalInfo } from './state.ts';

/** What a row says of its terminal beside its name and its marks. `runs` is its shell, or that it is elsewhere */
export type TerminalNode = TreeNode<{ runs?: string; target?: string; isInTab: boolean }>;

/** Where terminals are to be seen: one in the panel, and others each in a tab */
export interface TerminalPlaces {
  readonly inPanel: string | undefined;
  readonly inTabs: readonly string[];
}

/**
 * Makes the rows of these terminals. One that says what it said `before` is the very node it was, though its terminal may
 * be another object by then, as it is for all that a program reports: its row isn't drawn again for that, nor for the others.
 */
export function nodesOf(
  terminals: readonly Read<TerminalInfo>[],
  { inPanel, inTabs }: TerminalPlaces,
  before: readonly TerminalNode[] = [],
): TerminalNode[] {
  const known = new Map(before.map((node) => [node.id, node]));
  return terminals.map((terminal) => {
    const { id, shell, target } = terminal;
    const isInTab = inTabs.includes(id);
    const node: TerminalNode = {
      id,
      name: nameOfTerminal(terminal),
      isFaint: isInTab,
      isCurrent: id === inPanel,
      data: { runs: target ? `runs on ${target.label}` : shell && lastNameOf(shell), target: target?.label, isInTab },
    };
    const last = known.get(id);
    return last && isEqual(last, node) ? last : node;
  });
}
