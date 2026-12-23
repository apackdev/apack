// What the pictures are taken over: a small project as somebody would have it, in a folder of its own, with what was said
// and written about it. Each part is asked of the feature that keeps it. One the app has no feature for is left out, and
// said, so that nobody takes an empty screen for the feature's own.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import type { AppDriver } from '@apackdev/testing';
import { installFakeAgents, type FakeAgents } from '../../packages/default-setup/tests/_support/fake-agents/install.ts';

export interface LookData {
  /** The project's folder, a git repository with work in it that isn't committed */
  readonly project: string;
  /** A page for the in-app browser, served on this machine */
  readonly page: string;
  readonly agents: FakeAgents;
  /** What the app wouldn't take, each with why */
  readonly missing: readonly string[];
  remove(): void;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const SEARCH_BEFORE = `import { stations } from './stations.ts';

const cache = new Map<string, string[]>();

export function search(text: string): string[] {
  const known = cache.get(text);
  if (known) return known;
  const found = stations.filter((station) => station.name.includes(text)).map((station) => station.name);
  cache.set(text, found);
  return found;
}
`;
const SEARCH_AFTER = `import { stations } from './stations.ts';

const plain = (text: string) => text.normalize('NFD').replace(/\\p{M}/gu, '').toLowerCase();

/** The stations whose name holds the words, those that begin with them first */
export function search(text: string): string[] {
  const words = plain(text.trim());
  if (!words) return [];
  return stations
    .map((station) => ({ name: station.name, at: plain(station.name).indexOf(words) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at || a.name.localeCompare(b.name))
    .map(({ name }) => name);
}
`;
const README = `# Tideline

The next high and low water at two hundred stations, without an account and without a map.

## Running it

\`\`\`sh
npm install
npm run dev
\`\`\`

| Command | What it does |
| --- | --- |
| \`npm test\` | Runs the specs |
| \`npm run tables\` | Reads next year's tide tables |

> The tables are read once a year. Between two readings the app works without a connection.
`;
const DESIGN = `# How a tide is worked out

Each station has its **harmonic constants**, thirty-seven of them. A height is their sum at a moment.

1. Read the constants of the station
2. Add up each wave at the time asked for
3. Correct for the station's datum

- [x] Heights within 4 cm of the published ones
- [ ] The stations that follow another one

\`\`\`ts
const height = constants.reduce((sum, { amplitude, speed, phase }) => sum + amplitude * Math.cos(speed * hours - phase), datum);
\`\`\`
`;
const STATIONS = `export interface Station {
  name: string;
  /** Metres from the datum to mean sea level */
  datum: number;
}

export const stations: Station[] = [
  { name: 'Aberdeen', datum: 2.53 },
  { name: 'Brest', datum: 4.13 },
  { name: 'Málaga', datum: 0.42 },
  { name: 'Saint-Malo', datum: 6.78 },
];
`;

function makeProject(project: string) {
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: project,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' },
      stdio: 'pipe',
    });
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  };
  const commit = (message: string, author: string, ago: number) => {
    git('add', '-A');
    const date = new Date(Date.now() - ago).toISOString();
    git(
      '-c',
      `user.name=${author}`,
      '-c',
      `user.email=${author.split(' ')[0].toLowerCase()}@example.org`,
      'commit',
      '-qm',
      message,
      '--date',
      date,
    );
  };
  fs.mkdirSync(project, { recursive: true });
  git('init', '-qb', 'main');
  git('config', 'user.name', 'Robin Vale');
  git('config', 'user.email', 'robin@example.org');
  write('README.md', README.replace('two hundred', 'forty'));
  write(
    'package.json',
    `${JSON.stringify({ name: 'tideline', version: '0.3.0', type: 'module', scripts: { dev: 'vite', test: 'vitest run' } }, null, 2)}\n`,
  );
  write('src/stations.ts', STATIONS);
  commit('Start with the list of stations', 'Robin Vale', 21 * DAY);
  write('src/tides.ts', `export const heightAt = (hours: number, datum: number) => datum + Math.cos(hours / 6.21);\n`);
  write('docs/design.md', DESIGN);
  commit('Work a height out from the harmonic constants', 'Ines Moreau', 12 * DAY);
  write('src/search.ts', SEARCH_BEFORE);
  write(
    'src/search.test.ts',
    `import { expect, it } from 'vitest';\nimport { search } from './search.ts';\n\nit('finds a station by its name', () => {\n  expect(search('Brest')).toEqual(['Brest']);\n});\n`,
  );
  commit('Find a station by its name\n\nThe names are kept as they were found, so a second search is free.', 'Robin Vale', 5 * DAY);
  write('README.md', README);
  commit('Say how many stations there are', 'Ines Moreau', 26 * HOUR);
  git('branch', 'feature/moon-phases');
  git('branch', 'fix/time-zones');
  write('src/tides.ts', `export const heightAt = (hours: number, datum: number) => datum + 1.4 * Math.cos(hours / 6.21);\n`);
  git('stash', 'push', '-qm', 'Heights as Brest publishes them');
  git('worktree', 'add', '-q', `${project}-time-zones`, 'fix/time-zones');
  // What is being worked on: a change to commit, one that isn't ready, and a file git doesn't know
  write('src/search.ts', SEARCH_AFTER);
  git('add', 'src/search.ts');
  write('docs/design.md', DESIGN.replace('- [ ] The stations', '- [x] The stations').replace('4 cm', '3 cm'));
  write(
    'src/moon.ts',
    `/** How much of the moon is lit, from 0 to 1 */\nexport const moonlight = (days: number) => (1 - Math.cos((2 * Math.PI * days) / 29.53)) / 2;\n`,
  );
}

const PATCH = `diff --git a/src/search.ts b/src/search.ts
--- a/src/search.ts
+++ b/src/search.ts
@@ -1,12 +1,8 @@
 import { stations } from './stations.ts';
 
-const cache = new Map<string, string[]>();
+const plain = (text: string) => text.normalize('NFD').replace(/\\p{M}/gu, '').toLowerCase();
 
+/** The stations whose name holds the words, those that begin with them first */
 export function search(text: string): string[] {
-  const known = cache.get(text);
-  if (known) return known;
+  const words = plain(text.trim());
+  if (!words) return [];
`;
const PLAN = `## Find a station however its name is typed

Somebody who types *malaga* finds nothing, since the station is written *Málaga*.

1. Compare both without their accents and in lower case
2. Put the names that begin with the words first
3. Drop the cache: two hundred names take less than a millisecond

| Search | Before | After |
| --- | --- | --- |
| \`malaga\` | nothing | Málaga |
| \`st malo\` | nothing | Saint-Malo |

> The order of the names that only contain the words stays by name.`;

/** What a flow asks somebody in the chat, in each way there is, and what it was answered */
const ASKED = [
  {
    text: 'Which heights should it use?',
    blocks: [
      {
        type: 'choice',
        props: {
          choices: [
            { id: 'published', label: 'The published ones', description: 'Above the chart datum, as the harbour office gives them' },
            { id: 'own', label: 'Our own', description: 'Above mean sea level' },
          ],
          allowCustom: true,
        },
      },
    ],
    answer: 'published',
  },
  {
    text: 'What should be read for it?',
    blocks: [
      {
        type: 'choice',
        props: {
          multiSelect: true,
          modelValue: ['constants'],
          choices: [
            { id: 'constants', label: 'Harmonic constants' },
            { id: 'tables', label: 'Tables of next year' },
            { id: 'picture', label: 'A picture of the pier' },
          ],
        },
      },
    ],
    answer: ['constants', 'tables'],
  },
  {
    text: 'How is its name written?',
    blocks: [{ type: 'text', props: { placeholder: 'The name of the station', suggestions: ['Roscoff', 'Port of Roscoff'] } }],
    answer: 'Concarneau',
  },
  {
    text: 'Where are its tables?',
    blocks: [{ type: 'file-picker', props: { fileType: 'directory' } }],
    answer: '/Users/robin/tables',
  },
  {
    text: 'May it be added to the list of stations?',
    blocks: [{ type: 'approval', props: { allowReason: true } }],
    answer: { approved: true, reason: 'The heights agree with those that are published.' },
  },
];

/** Two weeks of threads, in the form they are exported in: the newest is a conversation with all a message can hold */
function threads() {
  const now = Date.now();
  const message = (sender: 'user' | 'assistant', ago: number, text: string, more: object = {}) => ({
    sender,
    timestamp: now - ago,
    text,
    ...more,
  });
  const block = (type: string, props: object) => ({ type, props });
  const asking = ({ text, blocks }: (typeof ASKED)[number], minutes: number) => message('assistant', minutes * MINUTE, text, { blocks });
  const thread = (topic: string, status: string, tags: string[], ago: number, more: object = {}) => ({
    id: `Thread-look-${topic.toLowerCase().replace(/\W+/g, '-')}`,
    topic,
    instructions: '',
    status,
    tags,
    shortCode: '',
    timestamp: now - ago,
    createdAt: now - ago - DAY,
    linkedThreads: [],
    artifacts: [],
    messages: [
      message('user', ago, `${topic}.`),
      message('assistant', ago - MINUTE, 'I looked at it and wrote down what I found. Nothing is changed yet.'),
    ],
    ...more,
  });
  return [
    thread('Find a station however its name is typed', 'In Progress', ['Bug', 'High Priority'], 25 * MINUTE, {
      pinned: true,
      instructions:
        'Somebody who types *malaga* finds nothing. The names should be found **without their accents**, in any case.\n\n- [x] Read how the search works\n- [ ] Change it, with a spec',
      artifacts: [
        {
          id: 'look-plan',
          artifactType: 'plan',
          title: 'Find a station however its name is typed',
          content: { status: 'approved', notes: PLAN, branch: 'feature/search' },
        },
        {
          id: 'look-diff',
          artifactType: 'diff',
          title: 'Changes',
          content: {
            summary: '1 file changed',
            files: [{ path: 'src/search.ts', changeType: 'modified', added: 8, removed: 6, patch: PATCH }],
          },
        },
        {
          id: 'look-text',
          artifactType: 'markdown',
          title: 'What was measured',
          content: '## Two hundred names\n\nA search takes **0.3 ms** without the cache and 0.1 ms with it.',
        },
      ],
      messages: [
        message(
          'user',
          25 * MINUTE,
          "Typing `malaga` finds nothing, because the station is written *Málaga*. Can you look at `src/search.ts` and tell me what you'd change?",
        ),
        message(
          'assistant',
          24 * MINUTE,
          "The search compares the names as they are written. I'd compare both sides without their accents and in lower case:\n\n```ts\nconst plain = (text: string) => text.normalize('NFD').replace(/\\p{M}/gu, '').toLowerCase();\n```\n\nThe cache can go as well: it keeps every text that was ever typed.\n\n| Search | Before | After |\n| --- | --- | --- |\n| `malaga` | nothing | Málaga |\n| `brest` | nothing | Brest |",
          {
            blocks: [
              block('thinking', {
                label: 'Thought for 6s',
                state: 'done',
                defaultOpen: false,
                content: 'The names have accents and the search is by their exact letters.',
              }),
              block('tool-activity', {
                state: 'done',
                entries: [
                  { id: 'e1', tool: 'Read', summary: 'src/search.ts', status: 'ok', durationMs: 31, outputSummary: '11 lines' },
                  { id: 'e2', tool: 'Grep', summary: 'search( in src', status: 'ok', durationMs: 220, outputSummary: '2 files' },
                  { id: 'e3', tool: 'Bash', summary: 'npm test', status: 'error', durationMs: 4200, outputSummary: '1 failed' },
                ],
              }),
            ],
          },
        ),
        message('user', 12 * MINUTE, 'Yes, please do both.'),
        message('assistant', 11 * MINUTE, '', { blocks: [block('markdown', { label: 'Plan', content: PLAN })] }),
        message('assistant', 10 * MINUTE, '', {
          blocks: [
            block('note', { variant: 'warning', label: 'Careful', content: 'Two stations have the same name without their accents.' }),
          ],
        }),
        message(
          'assistant',
          9 * MINUTE,
          'Done. A search now finds a name however it is typed, and those that begin with the words come first.',
          {
            blocks: [
              block('context-usage', {
                data: {
                  model: 'claude-sonnet-5-6',
                  totalTokens: 61_200,
                  maxTokens: 200_000,
                  percentage: 31,
                  categories: [
                    { name: 'System prompt', tokens: 3200, percentage: 1.6 },
                    { name: 'System tools', tokens: 14_800, percentage: 7.4 },
                    { name: 'Messages', tokens: 43_200, percentage: 21.6 },
                    { name: 'Free space', tokens: 138_800, percentage: 69.4 },
                  ],
                },
              }),
            ],
          },
        ),
      ],
    }),
    thread('Add the station of Roscoff', 'In Review', ['Feature'], 40 * MINUTE, { messages: ASKED.map((ask, i) => asking(ask, 40 - i)) }),
    thread('Add the station of Concarneau', 'Done', ['Feature'], 90 * MINUTE, {
      messages: ASKED.map((ask, i) => ({ ...asking(ask, 90 - i), blockResponse: ask.answer, responseTimestamp: now - (90 - i) * MINUTE })),
    }),
    thread('Show the time of each tide in the time zone of its station', 'In Review', ['Bug'], 3 * HOUR, { pinned: true }),
    thread('Draw the curve of a day', 'In Progress', ['Feature'], 7 * HOUR),
    thread('Say when the tables were last read', 'Open', ['Enhancement', 'Low Priority'], 26 * HOUR),
    thread('Which stations follow another one, and by how much', 'Open', ['Documentation'], 2 * DAY),
    thread('Phases of the moon beside the week', 'Backlog', ['Feature', 'Low Priority'], 3 * DAY),
    thread('A page that can be printed for a month of tides at one station, with the moon and the sun', 'Backlog', ['Feature'], 5 * DAY),
    thread('Heights are 11 cm too high at Brest', 'Done', ['Bug', 'High Priority'], 6 * DAY),
    thread('Read the tables of next year', 'Done', [], 9 * DAY),
    thread('Keep the last station that was looked at', 'Done', ['Enhancement'], 12 * DAY),
  ];
}

const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360">
<rect width="640" height="360" fill="#c9e2ee"/><circle cx="510" cy="86" r="34" fill="#f7d774"/>
<path d="M0 230q80-18 160 0t160 0 160 0 160 0v130H0z" fill="#3d7ea6"/><path d="M0 268q80-14 160 0t160 0 160 0 160 0v92H0z" fill="#2b5f82"/>
<path d="M60 196h330v14H60zM84 210h10v90H84zM170 210h10v90h-10zM256 210h10v90h-10zM342 210h10v90h-10zM350 120h30v76h-30z" fill="#5b4636"/></svg>`;

const WEB_PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Tides at Brest</title>
<style>body{font:16px/1.5 system-ui;max-width:42rem;margin:3rem auto;padding:0 1rem;color:#1c2b33}h1{font-size:1.6rem}td{padding:.4rem 2rem .4rem 0;border-top:1px solid #d5dde2}a{color:#0b63a5}</style>
<h1>Tides at Brest</h1><p>Heights are in metres above the datum of the chart.</p>
<table><tr><td>04:12<td>High<td>6.4<tr><td>10:31<td>Low<td>1.6<tr><td>16:38<td>High<td>6.1</table><p><a href="#week">The whole week</a></p></html>`;

/** What is said to an agent, each in a thread of its own, and what it says or asks then. It acts out what it is told: `script.mjs` beside the fake agents */
const CONVERSATIONS: Record<string, string> = {
  'read src/search.ts then say The specs come first then run npm test': 'npm test',
  'ask Which name should come first? The shorter one, The one that begins with the words': 'Which name should come first',
  'plan Fold both sides of the search': 'Fold both sides',
  'think Two names may be the same without their accents then say I am comparing the names now then read README.md then wait for ever':
    'I am comparing the names now',
};

/** Where a message to an agent is written */
export const composerIn = (page: Page) => page.locator('[data-onboarding-id="agent-chat-input"] .ProseMirror');

/** Fills the app with the project's data, and answers what the pictures need to know of it */
export async function fill(app: AppDriver, page: Page): Promise<LookData> {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-look-')));
  const project = path.join(root, 'tideline');
  makeProject(project);
  const agents = installFakeAgents(path.join(root, 'agents'));
  const server = await serve();
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const notes = notesWith(`${address}pier.svg`);
  const missing: string[] = [];

  /** One part of the data, which the app may have no place for */
  async function add(what: string, part: () => Promise<unknown>) {
    try {
      const outcome = (await part()) as { ok?: boolean; failure?: { message: string } } | undefined;
      if (outcome?.ok === false) missing.push(`${what}: ${outcome.failure?.message}`);
    } catch (error) {
      missing.push(`${what}: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}`);
    }
  }
  const set = (target: object, at: string[], value: unknown) => app.ask('host/settings', { type: 'update', target, path: at, value });
  const appSettings = { kind: 'app' };
  const settingsOf = (feature: string) => ({ kind: 'feature', featureRef: `default-setup/${feature}` });

  await add('projects', () =>
    set(
      appSettings,
      ['projects'],
      [
        { name: 'Tideline', directories: [project, `${project}-time-zones`], color: '#3B82F6' },
        { name: 'Notes', directories: [path.join(root, 'agents')], color: '#10B981' },
      ],
    ),
  );
  await add('a name', () => set(appSettings, ['personal'], { name: 'Robin Vale', address: { city: 'Brest', country: 'FR' } }));
  await add("the agents' programs", () =>
    set(settingsOf('agents'), ['agents'], Object.fromEntries(Object.entries(agents.paths).map(([id, program]) => [id, { program }]))),
  );
  await add("the agents' programs, as Code has them", () => set(settingsOf('code'), ['cliPaths'], agents.paths));
  await add('the sections of source control', () => set(settingsOf('code'), ['showWorktrees'], true));
  await add('the folder', () => app.send('default-setup/code', { type: 'SET_BASE_DIRECTORY', path: project }));
  await add('threads', () => {
    const directory = path.join(root, 'threads');
    fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory, 'exported-threads.json'), JSON.stringify({ version: 2, threads: threads() }));
    return app.ask('default-setup/threads', { type: 'import', directory });
  });
  for (const [title, content] of Object.entries(notes))
    await add(`the note "${title}"`, () => app.send('default-setup/notes', { type: 'CREATE_NOTE', title, content }));
  for (const [title, content] of Object.entries(notes))
    await add(`the page "${title}"`, () => app.ask('default-setup/pages', { type: 'add', title, content }));

  await app.navigate('default-setup/threads');
  for (const [script, answer] of Object.entries(CONVERSATIONS))
    await add(`the conversation "${script}"`, async () => {
      // The chat's own: the list of threads beside it has one too, which opens a form
      await page
        .getByRole('button', { name: /^New( thread)?$/ })
        .last()
        .click({ timeout: 10_000 });
      await page.waitForFunction(() => !document.querySelector('[data-message-id]'), undefined, { timeout: 10_000 });
      await composerIn(page).fill(script, { timeout: 10_000 });
      await page.keyboard.press('Enter');
      await page.locator('[data-sender="assistant"]').getByText(answer).last().waitFor({ timeout: 60_000 });
    });

  return {
    project,
    page: address,
    agents,
    missing,
    remove() {
      server.close();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

const notesWith = (picture: string): Record<string, string> => ({
  'What the harbour office said': `Call with the harbour office, **Thursday**.

- Their heights are above the *chart datum*, ours above mean sea level
- They publish on the first of March

They asked for a page that can be printed, and for the pier on it:

![The pier](${picture})`,
  'How a tide is worked out': DESIGN,
  'Stations to add': '- [x] Roscoff\n- [ ] Le Conquet\n- [ ] Concarneau',
});

function serve(): Promise<Server> {
  const server = createServer((request, response) => {
    const isPicture = request.url === '/pier.svg';
    response.setHeader('content-type', isPicture ? 'image/svg+xml' : 'text/html; charset=utf-8').end(isPicture ? PICTURE : WEB_PAGE);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}
