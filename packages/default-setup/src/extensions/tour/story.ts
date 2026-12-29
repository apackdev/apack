// What the tour is about, in the words that its halves go by: the backend makes the work up and plays the agents (`be/`),
// and the window drives through it (`fe/`).
import type { IdOf } from '@apackdev/sdk/define';

/** What an agent is asked while the person watches, in a thread of its own */
export const REQUEST = 'Typing malaga finds nothing, because the station is written Málaga. Can you fix the search?';
/** What it plans to do about it */
export const PLAN = 'Find a station however its name is typed';

/** What another agent is asked elsewhere, which then needs an answer */
export const MOON = {
  thread: 'Thread-tour-moon' as IdOf<'Thread'>,
  request: 'Show how much of the moon is lit on each day, beside its tides.',
  /** The one of its answers that the tour takes */
  answer: "The station's",
};

/** The page that is opened from what is found for a word */
export const PAGE = { title: 'How a tide is worked out', search: 'tide', holds: 'sum of its waves' };

/** The flow that is run by hand. It is one of those the pack ships */
export const FLOW = 'Summarize my open threads each weekday morning';
