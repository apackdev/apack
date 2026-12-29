// What answers in an agent's place while somebody is shown around: it works and asks as an agent does, over the made-up
// project, and what it says of that is so.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { makeProject, projectFolder, projectIsThere } from '#extensions/tour/be/project.ts';
import { standInFor } from '#extensions/tour/be/stand-in.ts';
import { MOON, PAGE, SEARCH, ZONES } from '#extensions/tour/story.ts';
import { programOf } from '#features/agents/be/programs.ts';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import { codexAgent } from '#features/agents/be/providers/codex/index.ts';
import { agentProviders } from '#features/agents/be/providers/index.ts';
import { filesIn, folderOf } from '../../_support/folders.ts';
import { takeTurn } from '../../features/agents/be/_support/agents-at-work.ts';

/** They take no time where nobody watches */
const [claude, codex] = [claudeCode, codexAgent].map((agent) => standInFor(agent, async (_ms, signal) => signal?.throwIfAborted()));

beforeEach(async () => {
  vi.stubEnv('APACK_TOUR', '1');
  vi.stubEnv('APACK_USER_DATA_DIR', folderOf());
  vi.stubEnv('GIT_CONFIG_GLOBAL', '');
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '');
  makeProject();
  await projectIsThere();
});
afterEach(() => vi.unstubAllEnvs());

const inProject = (file: string) => path.join(projectFolder(), file);
const tell = (agent: typeof claude, text: string) => takeTurn(agent, projectFolder(), text, {});
/** What it used, in order, as a reply shows it */
const used = (turn: Awaited<ReturnType<typeof tell>>) => [...turn.tools.values()].map(({ tool, summary }) => `${tool} ${summary}`);

/** What an expression comes to over what a file of the project exports */
async function evaluate(file: string, name: string, expression: string): Promise<unknown> {
  const script = `import { ${name} } from './${file}'; console.log(JSON.stringify(${expression}))`;
  const { stdout } = await execFileWhileWorking(process.execPath, ['--input-type=module', '--eval', script], { cwd: projectFolder() });
  return JSON.parse(stdout);
}
const search = () => evaluate('src/search.ts', 'search', `['malaga', 'BREST', 'Malo'].map(search)`);

it('gets the search wrong first: the town loses its accent', async () => {
  expect(await search()).toEqual([[], [], ['Saint-Malo']]);
  const turn = await tell(claude, SEARCH.request);
  expect(await turn.ended).toEqual({ outcome: 'done' });
  expect(turn.changed).toEqual([inProject(`src/${SEARCH.shows}`), inProject('src/search.ts')]);
  expect(await search()).toEqual([['Malaga'], ['Brest'], ['Saint-Malo']]);
});

it.each([
  ['has been undone', () => fs.promises.rm(projectFolder(), { recursive: true }).then(makeProject)],
  ['has not', async () => {}],
])('gets it right once it is told how, where what was done first %s', async (_when, undo) => {
  await (
    await tell(claude, SEARCH.request)
  ).ended;
  await undo();
  const turn = await tell(codex, SEARCH.instead);
  expect(await turn.ended).toEqual({ outcome: 'done' });
  expect(await search()).toEqual([['Málaga'], ['Brest'], ['Saint-Malo']]);
  expect(turn.text).toContain('all three pass');
  expect(filesIn(projectFolder())['src/search.test.ts'].match(/^it\(/gm)).toHaveLength(3);
});

it('shows what it uses by the names that its agent has for it', async () => {
  const wrong = await tell(claude, SEARCH.request);
  await wrong.ended;
  expect(used(wrong)).toEqual([
    'Read src/search.ts',
    'Read src/stations.ts',
    'Edit src/stations.ts',
    'Edit src/search.ts',
    'Bash npm test',
  ]);
  const elsewhere = await tell(codex, ZONES.request);
  await elsewhere.ended;
  expect(used(elsewhere)).toContain('command TZ=Asia/Tokyo npm test');
  expect(elsewhere.text).toContain('| Tokyo | 2 passed |');
  expect(elsewhere.changed).toEqual([]);
});

it('asks what it has to know, and goes on by the answer', async () => {
  const turn = await tell(claude, MOON.request);
  const { id, request } = await turn.asks();
  if (request.kind !== 'question') throw new Error(`It asks for ${request.kind}`);
  const [{ id: question, options = [] }] = request.questions;
  const chosen = options.find(({ label }) => label === MOON.answer)!;

  turn.running.answer(id, { kind: 'question', answers: { [question]: { selected: [chosen.id] } } });

  expect(await turn.ended).toEqual({ outcome: 'done' });
  expect(turn.text).toContain(`${MOON.answer} clock, then.`);
  // The moon was full on the first of these days, and new on the other
  const [full, dark] = (await evaluate(
    'src/moon.ts',
    'moonlightOn',
    `[moonlightOn('2026-12-24', 1), moonlightOn('2026-12-09', 1)]`,
  )) as number[];
  expect(full).toBeCloseTo(1, 1);
  expect(dark).toBeCloseTo(0, 1);
});

it('leaves alone what the person has written in the place of what it would change', async () => {
  fs.writeFileSync(inProject('src/search.ts'), '// Mine\n');
  const turn = await tell(codex, SEARCH.instead);
  expect(await turn.ended).toEqual({ outcome: 'done' });
  expect(fs.readFileSync(inProject('src/search.ts'), 'utf8')).toBe('// Mine\n');
  expect(turn.changed).toEqual([inProject('src/search.test.ts')]);
});

it('says who it is when it is told anything else', async () => {
  const turn = await tell(claude, 'Write me a poem');
  expect(await turn.ended).toEqual({ outcome: 'done' });
  expect(turn.text).toMatch(/^I'm only standing in for Claude Code here/);
  expect(turn.changed).toEqual([]);
});

it.each([
  ['the page of the tour', `Two people have asked. ${PAGE.holds}?`, /^\*\*On the page, where a height is shown/],
  ['anything else', 'Name this thread', /Claude Code would answer this/],
])('has a short answer to %s', async (_what, text, answer) => {
  expect(await claude.ask({ system: '', text, cwd: projectFolder() })).toMatch(answer);
});

it('is what the app has for each of its agents in a tour, and none of those is started there', () => {
  const standIns = agentProviders();
  for (const agent of standIns) expect(() => programOf(agent)).toThrow(`A stand-in takes the place of ${agent.name}`);

  vi.stubEnv('APACK_TOUR', '');
  const agents = agentProviders();
  expect(standIns.map(({ id, name }) => [id, name])).toEqual(agents.map(({ id, name }) => [id, name]));
  for (const agent of agents) expect(standIns).not.toContain(agent);
});
