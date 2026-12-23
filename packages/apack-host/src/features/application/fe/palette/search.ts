// The search across everything: every feature that can be searched is asked at once, and each is shown as it answers.
import type { SearchHit, SearchQuery } from '@apackdev/sdk/define';
import { errorMessage } from '@apackdev/sdk/utils/pure';

export interface SearchSource {
  /** The feature that answers, by its ref */
  readonly ref: string;
  /** What it finds, over its hits: `Pages` */
  readonly label: string;
}

/** Where one source is with its answer */
export interface SourceAnswer {
  readonly source: SearchSource;
  /** What it found, and the text it was asked for then */
  readonly hits: readonly SearchHit[];
  readonly text: string;
  readonly isLooking: boolean;
  /** Why it couldn't look the last time. It stays until it can, rather than coming and going with every letter */
  readonly failed?: string;
}

export type AskSource = (
  source: SearchSource,
  query: SearchQuery,
  signal: AbortSignal,
) => Promise<
  { readonly ok: true; readonly value: readonly SearchHit[] } | { readonly ok: false; readonly failure: { readonly message: string } }
>;

/** Whether one text goes on where the other stops. An empty one isn't about anything yet */
const isNear = (a: string, b: string): boolean => a === b || (a !== '' && b !== '' && (a.startsWith(b) || b.startsWith(a)));

/** One search, for as long as its palette is open. `changed` hears of each answer, in the order the sources were given in */
export function createSearch(ask: AskSource, changed: (answers: readonly SourceAnswer[]) => void) {
  let answers: readonly SourceAnswer[] = [];
  /** Aborts what was asked for the text before. Its answers are for nobody any more */
  let asked = new AbortController();
  const become = (next: readonly SourceAnswer[]) => changed((answers = next));

  return {
    look(sources: readonly SearchSource[], query: SearchQuery): void {
      asked.abort();
      const { signal } = (asked = new AbortController());
      become(
        sources.map((source): SourceAnswer => {
          const before = answers.find((answer) => answer.source.ref === source.ref);
          // As the text grows or shrinks, what was found for the one before stands in for the answer: the list would blink
          // at each letter without
          const { hits, text } = before && isNear(before.text, query.text) ? before : { hits: [], text: query.text };
          return { source, hits, text, isLooking: true, failed: before?.failed };
        }),
      );
      for (const source of sources) {
        const answered = (answer: Pick<SourceAnswer, 'hits' | 'failed'>) => {
          if (signal.aborted) return;
          become(answers.map((one) => (one.source === source ? { source, text: query.text, isLooking: false, ...answer } : one)));
        };
        ask(source, query, signal).then(
          (outcome) => answered(outcome.ok ? { hits: outcome.value } : { hits: [], failed: outcome.failure.message }),
          (error: unknown) => answered({ hits: [], failed: errorMessage(error) }),
        );
      }
    },

    /** Lets go of everything: what is still asked for, and what was found */
    stop(): void {
      asked.abort();
      become([]);
    },
  };
}
