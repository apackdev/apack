import { computed, shallowReactive, watch } from 'vue';
import { useFeature } from '#generated/fe.ts';
import { useAgentName } from './agent-name.ts';
import type { Where } from './be/agents.ts';
import type { FoundModels } from './be/provider.ts';

/** Where a message goes, for what an agent has there. How it is set to work makes no difference to that */
export function usePlace(where: () => Where) {
  const place = computed(() => {
    const { threadId, agent, folder, pickFolder } = where();
    return { threadId, agent, folder, pickFolder };
  });
  const chosen = useFeature('agents').view.chosen(() => place.value);
  /** The place, as a key. The agent may work in another folder there by now, such as the one that Code went to */
  const key = computed(() => JSON.stringify({ ...place.value, folder: chosen.data?.folder }));
  return { place, chosen, key };
}

/**
 * The models that the agent has where a message goes. Its program says which those are, and nothing says that they changed: it is
 * to be asked each time somebody looks, and what it said last stands until then
 */
export function useAgentModels(where: () => Where) {
  const { run, view } = useFeature('agents');
  const nameOf = useAgentName();

  const { place, chosen, key } = usePlace(where);
  const known = view.models(() => place.value, { keepPrevious: true });
  const found = computed((): FoundModels => known.data ?? { models: [] });
  /** How it went as it was asked last, by the place */
  const outcomes = shallowReactive(new Map<string, Awaited<ReturnType<typeof run.findModels>>>());
  /** Those that are being asked about */
  const asked = shallowReactive(new Set<string>());

  async function look(): Promise<void> {
    const here = key.value;
    if (asked.has(here)) return;
    asked.add(here);
    outcomes.set(here, await run.findModels(place.value));
    asked.delete(here);
  }

  // Which one answers is shown before anybody looks, so it is asked once where only the agent can say that
  watch(
    [() => chosen.data?.isByItself, key],
    ([isByItself, here]) => {
      if (isByItself && !outcomes.has(here)) void look();
    },
    { immediate: true },
  );

  /** What is to be said of them: that there are none to choose from yet, or why it couldn't say which it has */
  const note = computed(() => {
    const { agent } = place.value;
    const name = agent === undefined ? 'the agent' : nameOf(agent);
    if (asked.has(key.value)) return found.value.models.length === 0 ? `Asking ${name} for its models…` : undefined;
    const outcome = outcomes.get(key.value);
    // A refusal is Markdown, with a command in it as code. Here it is words alone
    return outcome && !outcome.ok ? `Couldn't ask ${name} for its models: ${outcome.failure.message.replaceAll('`', '')}` : undefined;
  });

  return { found, note, look };
}
