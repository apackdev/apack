// The project that a tour's agents work on: a few files in a folder that goes with the tour, kept by Git where this
// computer has it.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { GitRepository, GitUnusableError } from '@apackdev/git';
import { createLogger, reportError } from '@apackdev/sdk/events';
import { packDataDir } from '@apackdev/sdk/utils';
import { tell } from '#generated/events.ts';
import { packId } from '#generated/ref.ts';
import { APP_TIES } from '#features/sourceControl/be/app-git-repository.ts';
import { gitPath } from '#features/sourceControl/be/git-program.ts';

const DAY = 24 * 60 * 60 * 1000;

const README = `# Tideline

The next high and low water at four harbours, without an account.

| Command | What it does |
| --- | --- |
| \`npm run dev\` | Starts the site |
| \`npm test\` | Runs the tests |
`;

const PACKAGE = `${JSON.stringify(
  { name: 'tideline', version: '0.3.0', type: 'module', scripts: { dev: 'vite', test: 'vitest run' } },
  null,
  2,
)}\n`;

/** The stations, with the datum of Brest as somebody has it */
const stationsWith = (brest: number) => `export interface Station {
  name: string;
  /** Metres from the datum of the chart to mean sea level */
  datum: number;
}

export const stations: Station[] = [
  { name: 'Aberdeen', datum: 2.53 },
  { name: 'Brest', datum: ${brest} },
  { name: 'Málaga', datum: 0.42 },
  { name: 'Saint-Malo', datum: 6.78 },
];
`;

const TIDES = `export interface Wave {
  /** Metres */
  height: number;
  /** How far it turns in an hour, and where it began */
  speed: number;
  phase: number;
}

/** The height of the water, which is the sum of its waves */
export const heightAt = (hours: number, datum: number, waves: Wave[]): number =>
  waves.reduce((sum, { height, speed, phase }) => sum + height * Math.cos(speed * hours - phase), datum);
`;

const MOON = `const DAY = 24 * 60 * 60 * 1000;
const MONTH = 29.53;

/** How much of the moon is lit so many days after it was new, from 0 to 1 */
export const moonlight = (days: number): number => (1 - Math.cos((2 * Math.PI * days) / MONTH)) / 2;
`;

const SEARCHING = `/** The names of the stations that have \`text\` in them */
export function search(text: string): string[] {
  return stations.map(({ name }) => name).filter((name) => name.includes(text));
}
`;
const SEARCH = `import { stations } from './stations.ts';

${SEARCHING}`;

const SEARCH_TEST = `import { expect, it } from 'vitest';
import { search } from './search.ts';

it('finds a station by its name', () => {
  expect(search('Brest')).toEqual(['Brest']);
});

it('finds a station by a part of its name', () => {
  expect(search('Malo')).toEqual(['Saint-Malo']);
});
`;

/** A change to one of the files, as an editor makes it: what is there, and what takes its place */
export interface Change {
  file: string;
  from: string;
  to: string;
}

/** What the agent does that gets the search wrong: the town loses its accent, and the search still minds one */
export const WRONG_CHANGES: readonly Change[] = [
  { file: 'src/stations.ts', from: `{ name: 'Málaga', `, to: `{ name: 'Malaga', ` },
  {
    file: 'src/search.ts',
    from: SEARCHING,
    to: SEARCHING.replace('name.includes(text)', 'name.toLowerCase().includes(text.toLowerCase())'),
  },
];

/** What the one does that gets it right */
export const SEARCH_CHANGE: Change = {
  file: 'src/search.ts',
  from: SEARCHING,
  to: `/** A name as somebody may type it, without accents and capitals */
const plain = (text: string) => text.normalize('NFD').replace(/\\p{M}/gu, '').toLowerCase();

/** The names of the stations that have \`text\` in them, however it is typed */
export function search(text: string): string[] {
  return stations.map(({ name }) => name).filter((name) => plain(name).includes(plain(text)));
}
`,
};
export const SEARCH_TEST_CHANGE: Change = {
  file: 'src/search.test.ts',
  from: `  expect(search('Malo')).toEqual(['Saint-Malo']);
});
`,
  to: `  expect(search('Malo')).toEqual(['Saint-Malo']);
});

it('finds a station however its name is typed', () => {
  expect(search('malaga')).toEqual(['Málaga']);
});
`,
};

/** And what the one does that is asked for the moon */
export const MOON_CHANGE: Change = {
  file: 'src/moon.ts',
  from: `const MONTH = 29.53;
`,
  to: `const MONTH = 29.53;
/** When the moon was new */
const NEW = Date.UTC(2024, 0, 11, 11, 57);

/** How much of it is lit at noon of a day such as 2026-12-31, by a clock that many hours ahead of UTC */
export const moonlightOn = (day: string, hours: number): number =>
  moonlight((Date.parse(\`\${day}T12:00Z\`) - hours * 60 * 60 * 1000 - NEW) / DAY);
`,
};

/** How the project came to be, the first of it first */
const HISTORY: { message: string; days: number; files: Record<string, string> }[] = [
  {
    message: 'Start with the list of stations',
    days: 40,
    files: { 'README.md': README, 'package.json': PACKAGE, 'src/stations.ts': stationsWith(4.24) },
  },
  { message: 'Work a height out from its waves', days: 31, files: { 'src/tides.ts': TIDES, 'src/moon.ts': MOON } },
  { message: 'Correct the datum of Brest', days: 22, files: { 'src/stations.ts': stationsWith(4.13) } },
  { message: 'Find a station by its name', days: 5, files: { 'src/search.ts': SEARCH, 'src/search.test.ts': SEARCH_TEST } },
];

/** Where it is */
export const projectFolder = (): string => path.join(packDataDir(packId, 'tour'), 'tideline');

let making: Promise<void> | undefined;

/** Settles once the project is there with its history, which an agent waits for before it touches it */
export const projectIsThere = (): Promise<void> => making ?? Promise.resolve();

/** Starts on the project, whose folder is there at once for the app to be opened over. Answers false where there is one */
export function makeProject(): boolean {
  // All that runs in a tour goes without the person's own configuration of Git, which may sign their commits or run hooks
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
  if (fs.existsSync(projectFolder())) return false;
  fs.mkdirSync(projectFolder(), { recursive: true });
  making = make().catch((error: unknown) => reportError({ error, title: "The tour's project isn't complete", source: 'tour' }));
  return true;
}

async function make(): Promise<void> {
  const folder = projectFolder();
  let committedAt = '';
  const repository = await GitRepository.init(folder, {
    initialBranch: 'main',
    ties: {
      ...APP_TIES,
      git: gitPath(),
      environment: () => ({ ...APP_TIES.environment!(), GIT_AUTHOR_DATE: committedAt, GIT_COMMITTER_DATE: committedAt }),
    },
  }).catch((error: unknown) => {
    if (!(error instanceof GitUnusableError)) throw error;
    createLogger('tour').info('no Git to keep the project with', { error: error.message });
    return undefined;
  });
  // For what the person may commit, too
  if (repository) fs.appendFileSync(path.join(folder, '.git/config'), '[user]\n\tname = Robin Vale\n\temail = robin@example.org\n');
  for (const { message, days, files } of HISTORY) {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
      fs.writeFileSync(path.join(folder, file), text);
    }
    committedAt = new Date(Date.now() - days * DAY).toISOString();
    await repository?.stageFiles(Object.keys(files));
    await repository?.commit(message);
  }
  await repository?.close();
  // The folder may have been opened while it was no repository
  tell('sourceControl', { type: 'CHECK', byWindow: true });
}
