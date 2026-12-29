// What answers in an agent's place while somebody is shown around: it plans, works and asks as an agent does, over the
// made-up project, and what it says of that is so.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { makeProject, projectFolder, projectIsThere } from '#extensions/tour/be/project.ts';
import { standInFor } from '#extensions/tour/be/stand-in.ts';
import { MOON, PLAN, REQUEST } from '#extensions/tour/story.ts';
import { programOf } from '#features/agents/be/programs.ts';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import { agentProviders } from '#features/agents/be/providers/index.ts';
import { folderOf } from '../../_support/folders.ts';
import { takeTurn } from '../../features/agents/be/_support/agents-at-work.ts';

/** One that nobody watches, and that takes no time */
const standIn = standInFor(claudeCode, async (_ms, signal) => signal?.throwIfAborted());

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
const tell = (text: string, plan = false) => takeTurn(standIn, projectFolder(), text, { plan });

/** What an expression comes to over what a file of the project exports */
async function evaluate(file: string, name: string, expression: string): Promise<unknown> {
  const script = `import { ${name} } from './${file}'; console.log(JSON.stringify(${expression}))`;
  const { stdout } = await execFileWhileWorking(process.execPath, ['--input-type=module', '--eval', script], { cwd: projectFolder() });
  return JSON.parse(stdout);
}
const search = () => evaluate('src/search.ts', 'search', `['malaga', 'BREST', 'Malo'].map(search)`);

it('shows its plan first, and changes the project once that is approved', async () => {
  expect(await search()).toEqual([[], [], ['Saint-Malo']]);
  const turn = await tell(REQUEST, true);

  const { id, request } = await turn.asks();
  expect(request).toEqual({ kind: 'plan', plan: expect.stringContaining(`# ${PLAN}\n`) });
  expect(turn.changed).toEqual([]);
  turn.running.answer(id, { kind: 'plan', decision: 'approve' });

  expect(await turn.ended).toEqual({ outcome: 'done' });
  expect(turn.changed).toEqual([inProject('src/search.ts'), inProject('src/search.test.ts')]);
  expect(await search()).toEqual([['Málaga'], ['Brest'], ['Saint-Malo']]);
  expect(turn.text).toContain('All three tests pass');
  expect(fs.readFileSync(inProject('src/search.test.ts'), 'utf8').match(/^it\(/gm)).toHaveLength(3);
});

it('has no other plan, and says so to whoever wants one', async () => {
  const turn = await tell(REQUEST, true);
  const first = await turn.asks();
  turn.running.answer(first.id, { kind: 'plan', decision: 'revise', words: 'Shorter' });

  const again = await turn.asks();
  expect(again.request).toEqual(first.request);
  expect(turn.text).toContain('the only plan I have');
  turn.running.stop();
  expect(await turn.ended).toEqual({ outcome: 'stopped' });
});

it('carries the plan out alone, which is all that a thread is told that was started for it', async () => {
  const turn = await tell(`Carry this out:\n\n# ${PLAN}`);
  expect(await turn.ended).toEqual({ outcome: 'done' });
  expect(await search()).toEqual([['Málaga'], ['Brest'], ['Saint-Malo']]);
});

it('asks what it has to know, and goes on by the answer', async () => {
  const turn = await tell(MOON.request);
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
  const turn = await tell(REQUEST);
  expect(await turn.ended).toEqual({ outcome: 'done' });
  expect(fs.readFileSync(inProject('src/search.ts'), 'utf8')).toBe('// Mine\n');
  expect(turn.changed).toEqual([inProject('src/search.test.ts')]);
});

it('says who it is when it is told anything else', async () => {
  const turn = await tell('Write me a poem');
  expect(await turn.ended).toEqual({ outcome: 'done' });
  expect(turn.text).toMatch(/^I'm only standing in for Claude Code here/);
  expect(turn.changed).toEqual([]);
});

it.each([
  ['the message of a commit', 'Write a git commit message for this diff', /^fix\(search\): /],
  [
    'how threads stand',
    '# Show the moon beside the tides\n…\n# Another one\n…',
    /^- \*\*Show the moon.*under way.*\n- \*\*Another one\*\*: done/,
  ],
  ['anything else', 'Name this thread', /Claude Code would answer this/],
])('has a short answer to %s', async (_what, text, answer) => {
  expect(await standIn.ask({ system: '', text, cwd: projectFolder() })).toMatch(answer);
});

it('is what the app has for each of its agents in a tour, and none of those is started there', () => {
  const standIns = agentProviders();
  for (const agent of standIns) expect(() => programOf(agent)).toThrow(`A stand-in takes the place of ${agent.name}`);

  vi.stubEnv('APACK_TOUR', '');
  const agents = agentProviders();
  expect(standIns.map(({ id, name }) => [id, name])).toEqual(agents.map(({ id, name }) => [id, name]));
  for (const agent of agents) expect(standIns).not.toContain(agent);
});
