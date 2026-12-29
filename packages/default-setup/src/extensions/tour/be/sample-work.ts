// What is in the copy of the app that a tour runs in, before anything of it starts: threads that were talked in, pages, and
// a project to work on.
import { services } from '@apackdev/sdk/services';
import type { IdOf } from '@apackdev/sdk/define';
import { create } from '#generated/ears.ts';
import { rememberFolder } from '#features/code/be/last-folder.ts';
import { put } from '#features/pages/places.ts';
import type { NewPage } from '#features/pages/commands.ts';
import type { PageId } from '#features/pages/entities.ts';
import { chatCommands, threadCommands } from '#features/threads/be/repository/index.ts';
import { MOON, PAGE } from '../story.ts';
import { makeProject, projectFolder } from './project.ts';

const HOUR = 60 * 60 * 1000;

interface SampleThread {
  id?: IdOf<'Thread'>;
  topic: string;
  status: string;
  tags: string[];
  /** How long ago it was last talked in */
  hours: number;
  /** What was asked and what was answered, in turn */
  said: string[];
}

const THREADS: SampleThread[] = [
  {
    topic: 'Keep the last station somebody looked at',
    status: 'Done',
    tags: ['Enhancement'],
    hours: 74,
    said: [
      'Open the site on the station I looked at last.',
      'Done. The name of the station is kept in the browser, and the site opens on it. Without one it opens on the list.',
    ],
  },
  {
    topic: 'Heights are 11 cm too high at Brest',
    status: 'Done',
    tags: ['Bug', 'High Priority'],
    hours: 50,
    said: [
      'The heights at Brest are 11 cm above the ones that are published. Why?',
      'The datum of Brest was an old one: 4.24 m, and since 1996 it is **4.13 m**. I changed it in `src/stations.ts`, and all three heights I compared agree now.',
      'Do other stations have an old one too?',
      'I compared the rest of the list with the published datums. Brest was the only one.',
    ],
  },
  {
    topic: 'Print a month of tides on one page',
    status: 'Backlog',
    tags: ['Feature', 'Low Priority'],
    hours: 30,
    said: [
      'How much work is a page that can be printed, with a month of tides on it?',
      'About a day. The heights are there already. What is missing is a table with a row for each day, and a style for paper.',
    ],
  },
  {
    topic: 'Write the notes for version 0.4',
    status: 'In Review',
    tags: ['Documentation'],
    hours: 5,
    said: [
      'Write the notes for version 0.4 from what changed since 0.3.',
      'Here is a first version:\n\n- The heights at Brest agree with the published ones\n- The site opens on the station you looked at last\n\nTell me when the search is fixed, and I will add it.',
    ],
  },
  { id: MOON.thread, topic: 'Show the moon beside the tides', status: 'In Progress', tags: ['Feature'], hours: 2, said: [] },
];

const DESIGN = `The height of the water is the sum of its **waves**. Each comes from the moon or the sun, and turns at a speed of its own.

1. Read the waves of the station
2. Add up what each comes to at the hour asked for
3. Add the station's datum

| Wave | Comes from | Turns once in |
| --- | --- | --- |
| M2 | the moon | 12.42 hours |
| S2 | the sun | 12 hours |
| O1 | the moon | 25.82 hours |

\`\`\`ts
const height = waves.reduce((sum, wave) => sum + wave.height * Math.cos(wave.speed * hours - wave.phase), datum);
\`\`\`

> Heights are above the datum of the chart, as the harbour office gives them.
`;

const HARBOUR = `They publish next year's tables on the first of March.

- [x] Ask which datum the heights at Brest are above
- [ ] Send them the page that can be printed
`;

/** The pages, each with those under it */
interface SamplePage extends NewPage {
  under?: SamplePage[];
}
const PAGES: SamplePage[] = [
  {
    title: 'Tideline',
    icon: '🌊',
    content: 'The next high and low water at two hundred stations, without an account.',
    under: [
      { title: PAGE.title, content: DESIGN },
      { title: 'What the harbour office said', content: HARBOUR },
      {
        title: 'Before version 0.4',
        type: 'tasklist',
        under: [
          { title: 'Heights at Brest agree with the published ones', completed: true },
          { title: 'Find a station however its name is typed', completed: false },
          { title: 'Show the moon beside the tides', completed: false },
        ],
      },
    ],
  },
];

/** Fills the app with it, in the unit of whoever calls it. The person needs no setting up here, and is not asked for one */
export function makeSampleWork(): void {
  // The pack may start again in the same copy, where all of this is by then
  if (!makeProject()) return;
  services.onboarding.complete();
  services.settings.set({ kind: 'app' }, ['projects'], [{ name: 'Tideline', directories: [projectFolder()], color: '#3B82F6' }]);
  rememberFolder(projectFolder());
  for (const thread of THREADS) addThread(thread);
  addPages(PAGES);
}

function addThread({ id: given, topic, status, tags, hours, said }: SampleThread): void {
  const last = Date.now() - hours * HOUR;
  const { id } = threadCommands.create({ id: given, topic, instructions: '', status, tags, createdAt: last - HOUR });
  for (const [index, text] of said.entries()) {
    const timestamp = last - (said.length - index) * 2 * 60 * 1000;
    chatCommands.addMessage({ threadId: id, sender: index % 2 === 0 ? 'user' : 'assistant', text, timestamp });
  }
  threadCommands.update(id, { lastMessageTimestamp: last, lastVisitedTimestamp: last });
}

function addPages(pages: readonly SamplePage[], parent?: PageId): void {
  for (const { under = [], ...page } of pages) {
    const id = create('Document', page);
    put([id], { target: parent, position: 'inside' });
    addPages(under, id);
  }
}
