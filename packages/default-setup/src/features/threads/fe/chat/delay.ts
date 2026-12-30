// Why nothing comes of a turn for now, in words.
import { formatDateTime, formatTime } from '@apackdev/ui/format';
import type { TurnDelay } from '#features/agents/be/types.ts';

export const COMPACTING = 'Compacting the conversation…';

export function wordsOf(delay: TurnDelay): string {
  switch (delay.kind) {
    case 'retry':
      return `${troubleBy(delay.status)}. Trying again${delay.at ? ` at ${formatTime(delay.at, { seconds: true })}` : ''}…`;
    case 'limit':
      return `Waiting for your ${delay.which ?? 'usage limit'} to reset (${formatDateTime(delay.until)})…`;
    case 'compacting':
      return COMPACTING;
  }
}

/** What went wrong with a model, by the HTTP status it answered with, if it did */
function troubleBy(status: number | undefined): string {
  switch (status) {
    case undefined:
      return "The model can't be reached";
    case 429:
      return 'The model gets too many requests';
    case 503:
    case 529:
      return 'The model is overloaded';
    default:
      return `The model had an error (${status})`;
  }
}
