// The scripts and flows of whoever works on the project, and what the flows did: one goes well, one fails for want of a key,
// one goes on until it is stopped, and one can't work yet.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { FlowDocument } from '@apackdev/sdk/define';
import type { AppDriver } from '@apackdev/testing';

const SCRIPTS = 'default-setup/scripts';
const FLOWS = 'default-setup/flows';

const station = { type: 'string', title: 'Station', description: 'By its name', default: 'Brest' };

const HEIGHTS = {
  kind: 'action',
  label: 'Read the heights of a station',
  description: 'The high and low waters of as many days as are asked for',
  category: 'Tides',
  params: {
    type: 'object',
    properties: { station, days: { type: 'integer', title: 'Days', default: 2, minimum: 1, maximum: 31 } },
    additionalProperties: false,
  },
  output: {
    type: 'object',
    properties: { station: { type: 'string' }, heights: { type: 'array', items: { type: 'number' } } },
    required: ['station', 'heights'],
  },
  code: `// High and low in turn, each a little later than the one before
const tides = params.days * 4;
const heights = Array.from({ length: tides }, (_, i) => 4.13 + (i % 2 ? -2.4 : 2.3) * Math.cos(i / 40));
progress(\`\${tides} tides of \${params.station}\`);

return { station: params.station, heights: heights.map((height) => Number(height.toFixed(2))) };
`,
};
const DESCRIBE = {
  kind: 'prompt',
  label: 'Describe a week of tides',
  description: 'For somebody who walks on the beach',
  category: 'Tides',
  params: {
    type: 'object',
    properties: { station, heights: { type: 'array', title: 'Heights', items: { type: 'number' } } },
    required: ['heights'],
    additionalProperties: false,
  },
  code: `return \`Say in two sentences what the tides are like at \${params.station}, for somebody who walks on the beach.

High and low water in turn, in metres:
\${params.heights.join(', ')}\`;
`,
};
/** Its code names two things that are not there, which the editor marks */
const SEND = {
  kind: 'action',
  label: 'Send a page to the harbour office',
  category: 'Harbour office',
  params: { type: 'object', properties: { page: { type: 'string', title: 'Page' } }, required: ['page'], additionalProperties: false },
  code: `const answer = await fetch('https://example.org/pages', {
  method: 'POST',
  body: params.pages,
  signal,
});

return answr.status;
`,
};

/** The flows, by what the pictures need of each. The first two scripts are named by the ids they were given */
const flowsWith = (heights: string, describe: string) =>
  ({
    fails: {
      label: 'Say what the week is like',
      description: 'Reads the tides of Brest and has a model put them in words',
      triggers: [
        {
          id: 'started',
          on: { event: 'app.started' },
          steps: [
            { id: 'heights', type: 'action', action: heights, params: { station: 'Brest', days: 7 } },
            {
              id: 'any',
              type: 'branch',
              label: 'Are there any?',
              branches: [
                {
                  label: 'There are some',
                  when: { all: [{ path: '$.steps.heights.heights', op: 'not-empty' }] },
                  steps: [
                    {
                      id: 'describe',
                      type: 'model',
                      prompt: describe,
                      params: { station: '$.steps.heights.station', heights: '$.steps.heights.heights' },
                    },
                    { id: 'page', type: 'action', label: 'Put it on the page', code: 'return { page: params.last.text };\n' },
                  ],
                },
              ],
              else: [{ id: 'none', type: 'action', label: 'Say that there are none', code: "return 'The tables are empty';\n" }],
              elseLabel: 'There are none',
            },
          ],
        },
        { id: 'hand', on: { event: 'flow.run' }, steps: [{ id: 'read', type: 'action', action: heights, params: { days: 1 } }] },
      ],
    },
    goesWell: {
      label: 'Look at the tables on Mondays',
      triggers: [
        {
          id: 'monday',
          on: { schedule: '0 7 * * 1' },
          steps: [
            { id: 'heights', type: 'action', action: heights, params: { station: 'Saint-Malo' } },
            { id: 'count', type: 'action', label: 'Count them', code: 'return { tides: params.last.heights.length };\n' },
          ],
        },
      ],
    },
    goesOn: {
      label: "Read next year's tables",
      description: 'One station after another',
      triggers: [
        {
          id: 'yearly',
          on: { schedule: '30 6 1 * *' },
          steps: [
            { id: 'list', type: 'action', label: 'List the stations', code: "return ['Aberdeen', 'Brest', 'Málaga', 'Saint-Malo'];\n" },
            {
              id: 'read',
              type: 'action',
              label: 'Read each of them',
              code: "progress('Brest, 2 of 4');\nawait new Promise((_, end) => signal.addEventListener('abort', end));\n",
            },
            { id: 'say', type: 'action', label: 'Say that they are here', code: 'return `${params.steps.list.length} stations`;\n' },
          ],
        },
      ],
    },
    notYet: {
      label: 'Greet a new thread',
      triggers: [{ id: 'created', on: { event: 'thread.created' }, steps: [{ id: 'greet', type: 'action' }] }],
    },
  }) satisfies Record<string, FlowDocument>;

export interface LookFlows {
  /** Has the app hold none, or all of them again */
  show(which: 'none' | 'all'): Promise<void>;
  /** Has the one that fails start by itself, which the person is told of */
  fail(): Promise<void>;
}

/** Adds the scripts and the flows, changes one that the pack ships, and has two of the flows run. `folder` is for what it exports */
export async function addFlows(app: AppDriver, folder: string): Promise<LookFlows> {
  /** Asks a feature something, and fails with why it wouldn't */
  async function ask<T>(feature: string, name: string, args: object): Promise<T> {
    const outcome = await app.ask(feature, name, args);
    if (!outcome.ok) throw new Error(outcome.failure.message);
    return outcome.value as T;
  }
  const exportOf = async (feature: string, ids: string[]) => {
    const to = fs.mkdtempSync(path.join(folder, 'export-'));
    await ask(feature, 'exportTo', { ids, folder: to });
    return fs.readdirSync(to).map((name) => ({ name, text: fs.readFileSync(path.join(to, name), 'utf8') }));
  };

  const heights = await ask<string>(SCRIPTS, 'add', HEIGHTS);
  const describe = await ask<string>(SCRIPTS, 'add', DESCRIBE);
  await ask(SCRIPTS, 'add', SEND);
  const message = 'default-setup/commit-message';
  const [{ text }] = await exportOf(SCRIPTS, [message]);
  const { code } = JSON.parse(text) as { code: string };
  const plainer = code.replace(
    /- Use conventional commits[^\n]*\n(- Types:[^\n]*\n)?/,
    '- Write one plain sentence that says what changed\n',
  );
  if (plainer === code) throw new Error('The prompt for the message of a commit no longer asks for conventional commits');
  await ask(SCRIPTS, 'change', { id: message, changes: { code: plainer } });

  const ids: string[] = [];
  const add = async (document: FlowDocument, enabled: boolean) => {
    const id = await ask<string>(FLOWS, 'add', { document });
    ids.push(id);
    if (enabled) await ask(FLOWS, 'setEnabled', { id, enabled });
    return { id, ...document };
  };
  const { fails, goesWell, goesOn, notYet } = flowsWith(heights, describe);
  const failing = await add(fails, true);
  const going = await add(goesWell, true);
  await add(goesOn, true);
  await add(notYet, false);
  await ask(FLOWS, 'runNow', { flow: going, trigger: 'monday', payload: { date: '2026-12-21', time: '07:00', at: 1_798_000_000_000 } });
  const fail = () => app.send(FLOWS, { type: 'FLOW_EVENT', name: 'app.started', payload: {}, flow: failing.id });
  await fail();

  const files = await exportOf(FLOWS, ids);
  return {
    fail,
    async show(which) {
      if (which === 'none') return ask(FLOWS, 'remove', { ids });
      await ask(FLOWS, 'importFiles', { files });
      for (const id of ids.slice(0, 3)) await ask(FLOWS, 'setEnabled', { id, enabled: true });
    },
  };
}
