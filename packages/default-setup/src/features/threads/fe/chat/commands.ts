// What a message in the chat can begin with for the flows of this pack to carry out. An agent's own commands come with it.
import type { SlashCommand } from '@apackdev/ui/components/tiptap/extensions/command-suggestion';

export const FLOW_COMMANDS: readonly SlashCommand[] = [
  { name: 'pr2md', usage: 'PR number or GitHub URL (optional)' },
  { name: 'instructions', usage: 'Thread instructions text' },
];
