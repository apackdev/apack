import { computed, shallowReactive, watch } from 'vue';
import type { SlashCommand } from '@apackdev/ui/components/tiptap/extensions/command-suggestion';
import { usePlace } from '#features/agents/agent-models.ts';
import { useAgentName } from '#features/agents/agent-name.ts';
import type { Where } from '#features/agents/be/agents.ts';
import { useFeature } from '#generated/fe.ts';

/**
 * The skills and commands of its own that the agent has where a message goes, in the folder that it works in there. Its program
 * says which those are, and nothing says that they changed: it is asked each time somebody looks, and once more where the message
 * goes somewhere else meanwhile
 */
export function useSkills(where: () => Where, isLooking: () => boolean) {
  const { run } = useFeature('agents');
  const nameOf = useAgentName();
  /** What the user calls it. Which one it is may not be known yet as the window opens */
  const agent = computed(() => {
    const { agent: id } = where();
    return id === undefined ? 'the agent' : nameOf(id);
  });

  const { place, key } = usePlace(where);
  /** What was answered last for a place, which stands until it is answered anew */
  const answers = shallowReactive(new Map<string, Awaited<ReturnType<typeof run.findSkills>>>());
  /** Those that are being asked about */
  const asked = shallowReactive(new Set<string>());

  async function look(): Promise<void> {
    const here = key.value;
    if (here === undefined || asked.has(here)) return;
    asked.add(here);
    answers.set(here, await run.findSkills(place.value));
    asked.delete(here);
  }
  watch([isLooking, key], ([isNow]) => {
    if (isNow) void look();
  });

  const answer = computed(() => (key.value === undefined ? undefined : answers.get(key.value)));
  const skills = computed((): SlashCommand[] =>
    answer.value?.ok ? answer.value.value.skills.map((skill) => ({ ...skill, detail: agent.value })) : [],
  );

  /** What is to be said of them: that they are not known yet, or which are missing and why */
  const note = computed(() => {
    if (!answer.value) return key.value !== undefined && asked.has(key.value) ? `Asking ${agent.value} for its skills…` : undefined;
    if (answer.value.ok) return answer.value.value.without;
    // The chat draws an error as Markdown, with a command in it as code. Here it is words alone
    return `Couldn't ask ${agent.value} for its skills: ${answer.value.failure.message.replaceAll('`', '')}`;
  });

  return { skills, note };
}
