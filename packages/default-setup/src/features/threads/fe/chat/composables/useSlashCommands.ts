import { computed } from 'vue';
import type { SlashCommand } from '@apackdev/ui/components/tiptap/extensions/command-suggestion';
import { filledIn } from '#features/pages/tree.ts';
import { useFeature } from '#generated/fe.ts';
import type { ContextReference } from '../../../be/types.ts';

/** The slash commands the user wrote as pages, beside those there are already, whose names are taken */
export function useSlashCommands(others: () => readonly SlashCommand[]) {
  const pages = useFeature('pages').view.commands();
  const own = computed(() => {
    const taken = new Set(others().map(({ name }) => name));
    return (pages.data ?? []).filter(({ name }) => !taken.has(name));
  });
  const commands = computed(() => [...others(), ...own.value.map(({ name, description }): SlashCommand => ({ name, description }))]);

  /**
   * The message one of these pages stands for, with what was typed after its name, and what its text refers to. Nothing
   * for a page without a text, and for a command that is no page: that goes out by its name, for an agent or a flow to
   * carry out
   */
  function messageOf(name: string, typed: string): { text: string; context: ContextReference[] } | undefined {
    const page = own.value.find((command) => command.name === name);
    if (!page?.content.trim()) return undefined;
    return {
      text: filledIn(page.content, typed),
      context: page.references.map(({ type, id, label }) => ({ refType: type, refId: id, shortCode: '', label })),
    };
  }

  return { commands, messageOf };
}
