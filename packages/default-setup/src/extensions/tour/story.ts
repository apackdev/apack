// What the tour is about, in the words that its halves go by: the backend makes the work up and plays the agents (`be/`),
// and the window drives through it (`fe/`).
import type { IdOf } from '@apackdev/sdk/define';

/** What an agent is given as the tour begins, in a thread of its own */
interface Work {
  thread: IdOf<'Thread'>;
  topic: string;
  /** The agent, by its id */
  agent: string;
  request: string;
}
const work = <Rest extends object>(id: string, given: Omit<Work, 'thread'> & Rest) => ({ thread: id as Work['thread'], ...given });

/** One that has a question, which the tour answers */
export const MOON = work('Thread-tour-moon', {
  topic: 'Show the moon beside the tides',
  agent: 'claude-code',
  request: 'Show how much of the moon is lit on each day, beside its tides.',
  answer: "The station's",
});

/** One that gets it wrong. The tour undoes its turn, and tells the other agent what it is to do `instead` */
export const SEARCH = work('Thread-tour-search', {
  topic: 'Typing malaga finds nothing',
  agent: 'claude-code',
  request: 'Typing malaga finds nothing, though there is a station Málaga. Can you fix that?',
  instead: 'Keep the town as Málaga. Have the search ignore accents instead.',
  /** What the other one says first */
  begins: "Then the list stays as it was, and I'll change how the search compares.",
});

/** One that only takes its time */
export const ZONES = work('Thread-tour-zones', {
  topic: 'Run the tests in other time zones',
  agent: 'codex',
  request: 'Before version 0.4 goes out, run the tests in a few other time zones.',
});

export const AT_WORK: readonly Work[] = [MOON, SEARCH, ZONES];

/** What was said in a thread weeks ago, and what it is looked for by */
export const SAID = { search: 'datum of brest', holds: 'since 1996' };

/** The page that an agent answers once it has the tag, and what does that: a flow of those the pack ships */
export const PAGE = { title: 'Feet or metres?', holds: 'Where should a height be turned into feet', tag: 'ask' };
export const FLOW = {
  id: 'default-setup/ask-about-page',
  label: 'Have an agent answer a page I tag “ask”',
  /** What it runs on, which is its first step */
  begins: 'A page was tagged',
  search: 'answer a page',
};
