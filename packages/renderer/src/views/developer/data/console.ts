// The console's memory: the code in its editor, the run that goes on, and how the last one ended. The window keeps it, so
// a person can look at something else meanwhile and find it when they are back. What they wrote is there after a restart too.
import { computed, markRaw, type Ref } from 'vue';
import { HOST, type CodeAnswer, type CodeRequest, type DeveloperFeature } from '@apackdev/host/fe';
import { useFeature, useSurfaceDraft, useSurfaceMemory } from '@apackdev/sdk/fe';

export type CodeKind = CodeRequest['kind'];

/** How many items of a list the console shows. It says how many there are of a longer one */
const SHOWN = 5_000;

/** How a run of the console's code ended */
export type CodeEnd =
  | { readonly kind: 'answered'; readonly answer: CodeAnswer }
  | {
      readonly kind: 'failed';
      readonly text: string;
      /** The app ended the query, which held everything else up */
      readonly isTooLong: boolean;
    }
  /** The person waited no longer. The app ends a query by itself, unless it was let run as long as it needs */
  | { readonly kind: 'stopped'; readonly isUnlimited: boolean };

/** The code in the editor. There is none until a person was there, or something was chosen for it */
export function useConsoleCode(kind: CodeKind) {
  const code = useSurfaceDraft<string | undefined>(HOST.developer, `${kind}:code`, undefined);
  const given = useSurfaceDraft(HOST.developer, `${kind}:given`, '');
  return {
    code,
    /** Takes the place of what is there: an example, saved code, what an agent wrote */
    put: (text: string) => {
      code.value = given.value = text;
    },
    /** Whether a person wrote some of it, which is theirs to lose */
    isOwn: () => !!code.value?.trim() && code.value !== given.value,
  };
}

export function useConsole(kind: CodeKind) {
  const { run } = useFeature<DeveloperFeature>(HOST.developer);
  const { code, put } = useConsoleCode(kind);
  const memory = <T>(name: string, initial: T): Ref<T> => useSurfaceMemory(HOST.developer, `${kind}:${name}`, initial);

  const running = memory<AbortController | undefined>('running', undefined);
  const last = memory<CodeEnd | undefined>('last', undefined);

  async function start({ isUnlimited = false } = {}) {
    if (running.value || !code.value?.trim()) return;
    const request = { kind, code: code.value, limit: SHOWN, ...(isUnlimited && { isUnlimited }) };
    const outcome = await stoppable(running, (signal) => run.runCode(request, { signal }));
    if (!outcome) last.value = { kind: 'stopped', isUnlimited };
    // An answer may be large, and nothing in it changes
    else if (outcome.ok) last.value = { kind: 'answered', answer: markRaw(outcome.value) };
    else last.value = { kind: 'failed', text: outcome.failure.message, isTooLong: outcome.failure.kind === 'too-long' };
  }

  /** Takes a row out of what is shown, once it is deleted */
  function forget(id: string) {
    if (last.value?.kind !== 'answered' || !Array.isArray(last.value.answer.result)) return;
    const { answer } = last.value;
    const items = answer.result as readonly ({ readonly id?: unknown } | null)[];
    const left = items.filter((item) => item?.id !== id);
    const count = (answer.count ?? items.length) - (items.length - left.length);
    last.value = { kind: 'answered', answer: markRaw({ ...answer, result: left, count }) };
  }

  const words = useSurfaceDraft(HOST.developer, `${kind}:words`, '');
  const writing = memory<AbortController | undefined>('writing', undefined);
  const problem = memory<string | undefined>('problem', undefined);

  /** Has an agent write the code from `words` */
  async function write() {
    if (writing.value || !words.value.trim()) return;
    problem.value = undefined;
    const outcome = await stoppable(writing, (signal) => run.writeCode({ kind, words: words.value }, { signal }));
    if (outcome?.ok) put(outcome.value);
    else problem.value = outcome?.failure.message;
  }

  return {
    code,
    put,
    last,
    isRunning: computed(() => running.value !== undefined),
    start,
    /** Waits for the answer no longer */
    stop: () => running.value?.abort(),
    forget,
    words,
    isWriting: computed(() => writing.value !== undefined),
    write,
    stopWriting: () => writing.value?.abort(),
    /** Why no code came of the words */
    problem,
  };
}

/** What `ask` resolves to, or nothing once a person stopped it by what `going` holds meanwhile */
async function stoppable<T>(going: Ref<AbortController | undefined>, ask: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
  const stopping = markRaw(new AbortController());
  going.value = stopping;
  try {
    return await ask(stopping.signal);
  } catch (error) {
    if (stopping.signal.aborted) return undefined;
    throw error;
  } finally {
    going.value = undefined;
  }
}
