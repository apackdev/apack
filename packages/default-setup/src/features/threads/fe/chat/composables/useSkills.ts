import { computed, shallowReactive, watch } from 'vue';
import type { SlashCommand } from '@apackdev/ui/components/tiptap/extensions/command-suggestion';
import { useAgentName } from '#features/agents/agent-name.ts';
import type { Where } from '#features/agents/be/agents.ts';
import { useFeature } from '#generated/fe.ts';

/**
 * The skills and commands of its own that the agent has where a message goes, and in the `folder` that it works in there, once it
 * does. Its program says which those are, and nothing says that they changed: it is asked each time somebody looks, and once more
 * where the message goes somewhere else meanwhile
 */
export function useSkills(where: () => Where, folder: () => string | undefined, isLooking: () => boolean) {
  const { run, view } = useFeature('agents');
  const newThread = view.newThread();
  const nameOf = useAgentName();
  /** What the user calls it. Which one it is may not be known yet as the window opens */
  const agent = computed(() => {
    const { agent: id } = where();
    return id === undefined ? 'the agent' : nameOf(id);
  });

  /** Where a message goes, as a key, with the folder that is: whether it is planned there first makes no difference */
  const place = computed(() => {
    const at = where();
    return JSON.stringify({ ...at, plan: undefined, folder: at.folder ?? folder() ?? newThread.data?.folder });
  });
  /** What was answered last for a place, which stands until it is answered anew */
  const answers = shallowReactive(new Map<string, Awaited<ReturnType<typeof run.findSkills>>>());
  /** Those that are being asked about */
  const asked = shallowReactive(new Set<string>());

  async function look(): Promise<void> {
    const here = place.value;
    if (asked.has(here)) return;
    asked.add(here);
    answers.set(here, await run.findSkills(where()));
    asked.delete(here);
  }
  watch([isLooking, place], ([isNow]) => {
    if (isNow) void look();
  });

  const answer = computed(() => answers.get(place.value));
  const skills = computed((): SlashCommand[] =>
    answer.value?.ok ? answer.value.value.skills.map((skill) => ({ ...skill, detail: agent.value })) : [],
  );

  /** What is to be said of them: that they are not known yet, or which are missing and why */
  const note = computed(() => {
    if (!answer.value) return asked.has(place.value) ? `Asking ${agent.value} for its skills…` : undefined;
    if (answer.value.ok) return answer.value.value.without;
    // The chat draws an error as Markdown, with a command in it as code. Here it is words alone
    return `Couldn't ask ${agent.value} for its skills: ${answer.value.failure.message.replaceAll('`', '')}`;
  });

  return { skills, note };
}
