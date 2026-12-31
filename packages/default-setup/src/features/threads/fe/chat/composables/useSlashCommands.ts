import { computed } from 'vue';
import type { commandIn, SlashCommand } from '@apackdev/ui/components/tiptap/extensions/command-suggestion';
import type { Where } from '#features/agents/be/agents.ts';
import { labelOfEffort } from '#features/agents/model-choice.ts';
import { filledIn } from '#features/pages/tree.ts';
import { useFeature } from '#generated/fe.ts';
import type { ContextReference } from '../../../be/types.ts';
import { CHAT_COMMANDS, chatCommandsWith, type ChatCommandName } from '../../../chat-commands.ts';
import type { Said } from '../chat-actions.ts';
import { useSkills } from './useSkills.ts';

/** `[low | medium | high]` */
const oneOf = (names: readonly string[]) => (names.length > 0 ? `[${names.join(' | ').toLowerCase()}]` : undefined);

/**
 * What a message can begin with after a `/`: what the chat does itself, what the app does for the agent it goes to, the pages that
 * the user wrote for it, and what that agent has of its own. Where two have one name, the first of them is meant
 */
export function useSlashCommands(where: () => Where, isLooking: () => boolean, efforts: () => readonly string[]) {
  const agents = useFeature('agents').view.agents();
  const pages = useFeature('pages').view.commands();
  const { skills, note } = useSkills(where, isLooking);

  const agent = computed(() => agents.data?.find(({ id }) => id === where().agent));
  const modes = computed(() => agent.value?.modes ?? []);
  const ofChat = computed(() => chatCommandsWith(modes.value));
  /** What can follow the name of one, where that is the agent's to say */
  const usages = computed((): Partial<Record<ChatCommandName, string>> => ({
    effort: oneOf(efforts().map(labelOfEffort)),
    permissions: oneOf(modes.value.map(({ label }) => label)),
  }));
  const ofApp = computed(() => agent.value?.commands ?? []);
  const ofUser = computed(() => {
    const taken = new Set<string>([...ofChat.value, ...ofApp.value.map(({ name }) => name)]);
    return (pages.data ?? []).filter(({ name }) => !taken.has(name));
  });
  const commands = computed(() => {
    const all: SlashCommand[] = [
      ...ofChat.value.map((name) => ({ name, usage: usages.value[name], ...CHAT_COMMANDS[name] })),
      ...ofApp.value,
      ...ofUser.value.map(({ name, description }) => ({ name, description })),
    ];
    const taken = new Set(all.map(({ name }) => name));
    return [...all, ...skills.value.filter(({ name }) => !taken.has(name))];
  });

  /**
   * What is said by what is `written`, which may begin with one of them. A page says its text, with what that refers to. What the
   * app does goes out by its name, and so does a page without a text, for a flow to carry out. All else is said as it is written:
   * an agent knows its own by their names
   */
  function saidBy(written: string, begins: ReturnType<typeof commandIn>): Pick<Said, 'text' | 'command'> & { context: ContextReference[] } {
    const name = begins?.command.name;
    const page = ofUser.value.find((command) => command.name === name);
    if (begins && page?.content.trim()) {
      return {
        text: filledIn(page.content, begins.text),
        context: page.references.map(({ type, id, label }) => ({ refType: type, refId: id, shortCode: '', label })),
      };
    }
    const isCarriedOut = page !== undefined || ofApp.value.some((command) => command.name === name);
    return { ...(begins && isCarriedOut ? { text: begins.text, command: name } : { text: written }), context: [] };
  }

  return {
    commands,
    /** The one of the chat that a message begins with, where it is no other of the name */
    chatCommandIn: (begins: ReturnType<typeof commandIn>) => ofChat.value.find((name) => name === begins?.command.name),
    /** What is said below the list of them */
    note,
    saidBy,
  };
}
