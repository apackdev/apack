import { computed, onScopeDispose, shallowReactive, watch } from 'vue';
import { useFeature } from '#generated/fe.ts';
import { useAgentName } from './agent-name.ts';
import type { Where } from './be/agents.ts';
import type { KnownModels } from './be/models.ts';

/** Where a message goes, for what an agent has there. How it is set to work makes no difference to that */
export function usePlace(where: () => Where) {
  const place = computed(() => {
    const { threadId, agent, folder, pickFolder } = where();
    return { threadId, agent, folder, pickFolder };
  });
  const chosen = useFeature('agents').view.chosen(() => place.value);
  /**
   * The place, as a key, once it is known which folder that is. The agent may work in another one there by now, such as the one that
   * Code went to
   */
  const key = computed(() => (chosen.status === 'loading' ? undefined : JSON.stringify({ ...place.value, folder: chosen.data?.folder })));
  return { place, chosen, key };
}

/**
 * The models that the agent has where a message goes. Its program says which those are, and nothing says that they changed: it is
 * to be asked each time somebody looks, and what it said last stands until then. With `asksAtOnce` somebody does from the start
 */
export function useAgentModels(where: () => Where, { asksAtOnce = false }: { asksAtOnce?: boolean } = {}) {
  const { run, view } = useFeature('agents');
  const nameOf = useAgentName();

  const { place, chosen, key } = usePlace(where);
  const known = view.models(() => place.value, { keepPrevious: true });
  const found = computed((): KnownModels => known.data ?? { models: [], isFromElsewhere: true });
  /** How it went as it was asked last, by the place */
  const outcomes = shallowReactive(new Map<string, Awaited<ReturnType<typeof run.findModels>>>());
  /** What it is being asked, by the place */
  const asked = shallowReactive(new Map<string, Promise<void>>());
  /** Calls off what is asked for a place once the message goes to another */
  let leaving = new AbortController();
  /** Whether it is known where the message goes, and what there is there as the agent said it last. For a moment it is not as that changes */
  const isKnown = computed(() => key.value !== undefined && known.status !== 'loading');

  function ask(here: string): Promise<void> {
    const { signal } = leaving;
    const asking = run.findModels(place.value, { signal }).then(
      (outcome) => {
        outcomes.set(here, outcome);
        asked.delete(here);
      },
      (error: unknown) => {
        if (!signal.aborted) throw error;
      },
    );
    asked.set(here, asking);
    return asking;
  }

  function callOff(there: string): void {
    leaving.abort();
    leaving = new AbortController();
    asked.delete(there);
  }

  /**
   * Has it asked, and answers once it has said which it has: whether the message still goes there. With `anew` what it is being asked
   * is called off, as its program may be another by now
   */
  async function look({ anew = false }: { anew?: boolean } = {}): Promise<boolean> {
    const here = key.value;
    if (here === undefined) return false;
    if (anew) callOff(here);
    await (asked.get(here) ?? ask(here));
    return key.value === here;
  }

  /** Which one answers is shown before anybody looks, and so is what there is to choose from. This holds where only the agent can say it */
  const isToBeAsked = computed(
    () => isKnown.value && (asksAtOnce || chosen.data?.isByItself === true || found.value.isFromElsewhere === true),
  );
  watch(
    [key, isToBeAsked],
    ([here, isIt], [before]) => {
      if (before !== undefined && here !== before) callOff(before);
      // A thread says it itself from its first turn on. A new chat is asked about each time, for the agent may go by another since
      if (here !== undefined && isIt && (place.value.threadId === undefined || !outcomes.has(here))) void look();
    },
    { immediate: true },
  );
  onScopeDispose(() => leaving.abort());

  /** What is to be said of them: that they aren't known yet, or why it couldn't say which it has */
  const note = computed(() => {
    if (key.value === undefined) return undefined;
    const { agent } = place.value;
    const name = agent === undefined ? 'the agent' : nameOf(agent);
    if (asked.has(key.value)) {
      const isNews = found.value.models.length === 0 || found.value.isFromElsewhere;
      return isNews ? `Asking ${name} for its models…` : undefined;
    }
    const outcome = outcomes.get(key.value);
    // A refusal is Markdown, with a command in it as code. Here it is words alone
    return outcome && !outcome.ok ? `Couldn't ask ${name} for its models: ${outcome.failure.message.replaceAll('`', '')}` : undefined;
  });

  return { found, note, look, isKnown };
}
