// Every turn that was recorded of Claude Code, said to the app once more: it has to hear in it what is there. And what it printed
// for a person to read.
import { describe, expect, it } from 'vitest';
import { windowIn } from '#features/agents/be/providers/claude-code/context.ts';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import type { Inventory, PermissionResult } from '#features/agents/be/providers/claude-code/protocol.ts';
import { settingsOf } from '#features/agents/be/settings-schema.ts';
import type { JournalEntry } from '../../../../_support/agent-programs.ts';
import { agentsAtWork, listener, PLAIN_TURN, type HeardTurn } from '../_support/agents-at-work.ts';
import {
  answerAsRecorded,
  expectWords,
  heardIn,
  hearsAllItReads,
  linesToSay,
  playing,
  processesOf,
  recordingsOf,
  type Line,
} from '../_support/replay.ts';

const work = agentsAtWork();

/** What each result says that its session used since it began: the app adds up another count, and has to come to the same */
const COUNTS = {
  input: 'inputTokens',
  output: 'outputTokens',
  cacheRead: 'cacheReadInputTokens',
  cacheWrite: 'cacheCreationInputTokens',
  reasoning: 'thinkingTokens',
} as const;
type Used = Record<keyof typeof COUNTS | 'cost', number>;

function usedBy({ modelUsage, total_cost_usd: cost }: Line): Used {
  const models = Object.values(modelUsage as Record<string, Record<string, number>>);
  const sums = Object.entries(COUNTS).map(([name, its]) => [name, models.reduce((sum, model) => sum + model[its], 0)]);
  return { ...Object.fromEntries(sums), cost };
}

/** What was used of that since the session had used `before` */
function usageSince(before: Used | undefined, by: Used | undefined): HeardTurn['usage'] {
  if (!by) return {};
  const { cost, reasoning, ...tokens } = before
    ? (Object.fromEntries(Object.entries(by).map(([name, count]) => [name, count - before[name as keyof Used]])) as Used)
    : by;
  if (tokens.input === 0) return {};
  return { tokens: { ...tokens, ...(reasoning > 0 && { reasoning }) }, cost: expect.closeTo(cost, 9) };
}

/** What comes with it that is offered for a message to begin with. The other commands it has are of no use here, or the app's (`inventory.ts`) */
const OFFERED = `agents batch claude-api code-review compact config context dataviz debug deep-research doctor
  fewer-permission-prompts goal init insights mcp model plugin-authoring recap rename run run-skill-generator
  security-review simplify team-onboarding update-config usage verify workflow-authoring`.split(/\s+/);

describe.each(recordingsOf('claude-code'))('Claude Code $version', ({ cases }) => {
  type Block = { type: string; text?: string; thinking?: string; id?: string; name?: string; tool_use_id?: string; is_error?: boolean };
  const QUESTIONS = ['AskUserQuestion', 'ExitPlanMode'];

  /** What is in its lines for the app to hear */
  function inLines(said: Line[], answers: Map<string, { behavior?: string }>) {
    const messages = said.flatMap((line) => {
      const { content, model } = (line.message ?? {}) as { content?: Block[]; model?: string };
      const isReply = line.type === 'assistant' && line.parent_tool_use_id === null && model !== '<synthetic>';
      return Array.isArray(content) ? [{ content, isReply }] : [];
    });
    const blocks = messages.flatMap(({ content }) => content);
    const denied = new Set(
      said.flatMap(({ type, subtype, request_id: id, request, tool_use_id: tool }) => {
        if (subtype === 'permission_denied') return [tool];
        const isDenied = type === 'control_request' && answers.get(id as string)?.behavior === 'deny';
        return isDenied ? [(request as Line).tool_use_id] : [];
      }),
    );
    /** How each tool went that goes on in the background, whatever it answered as it began: with its program, where nothing says */
    const went = new Map(
      said.flatMap(({ subtype, tool_use_id: tool, status, is_backgrounded: isLeft }): Array<[unknown, string]> => {
        if (subtype === 'task_started' && isLeft) return [[tool, 'stopped']];
        return subtype === 'task_notification' ? [[tool, { completed: 'ok', failed: 'error' }[status as string] ?? 'stopped']] : [];
      }),
    );
    const results = said.filter(({ type }) => type === 'result');
    const last = results.at(-1) as { is_error: boolean; result?: string; session_id: string } | undefined;
    const reply = messages.filter(({ isReply }) => isReply).flatMap(({ content }) => content);
    const texts = reply.flatMap(({ text }) => text || []);
    // By a command of its own it goes into a session that knows nothing. The chat stays in the one it was in
    const left = said.findIndex(({ type }) => type === 'conversation_reset');
    const inIt = left < 0 ? said : said.slice(0, left);
    const isDone = last !== undefined && !last.is_error && left < 0;
    return {
      outcome: isDone ? 'done' : 'failed',
      // A session that is shortened is another from there on
      ref: isDone ? last.session_id : (inIt.findLast(({ subtype }) => subtype === 'init')?.session_id ?? ''),
      texts: texts.length > 0 || last?.is_error ? texts : [last?.result ?? ''],
      thoughts: reply.flatMap(({ thinking }) => thinking || []),
      tools: Object.fromEntries(
        blocks.flatMap(({ type, id, name }) => {
          if (type !== 'tool_use' || QUESTIONS.includes(name!)) return [];
          if (went.has(id)) return [[id, went.get(id)]];
          const answer = blocks.find(({ tool_use_id: of }) => of === id);
          if (!answer) return [[id, denied.has(id) ? 'denied' : 'running']];
          return [[id, answer.is_error ? (denied.has(id) ? 'denied' : 'error') : 'ok']];
        }),
      ),
    };
  }

  const isMessage = ({ type }: Line) => type === 'user';
  const isAbove = ({ shouldQuery }: Line) => shouldQuery === false;
  const conversations = cases.flatMap((each) => {
    const talks = processesOf(each).filter((entries) => entries.some(({ told }) => told && isMessage(told)));
    return talks.length > 0 ? [[each.name, talks] as const] : [];
  });

  it.each(conversations)('%s', async (_, talks) => {
    const problems = hearsAllItReads();
    /** What each session had used by the end of its last turn */
    const used = new Map<unknown, Used>();
    for (const entries of talks) {
      const { args = [] } = entries.find(({ agent }) => agent)!;
      const valueOf = (option: string) => args.find((_, index) => args[index - 1] === option);
      const mode = valueOf('--permission-mode');
      const answers = new Map(
        entries.flatMap(({ told }) => {
          const { request_id: id, response } = (told?.type === 'control_response' ? told.response : {}) as Line;
          return id === undefined ? [] : [[id as string, response as Partial<PermissionResult>] as const];
        }),
      );
      const said = entries.flatMap((entry) => (entry.said ? [entry.said] : []));
      const messages = entries.flatMap(({ told }) => (told && isMessage(told) ? [told] : []));
      const above = messages.find(isAbove);
      const first = messages.find((line) => !isAbove(line));
      const isTold = (line: Line) => line === above || line === first || line.type === 'control_response';
      const { ended } = entries.at(-1) as { ended: { code: number } } & JournalEntry;
      // One that the app ended waits for nothing either
      const byItself = ended.code !== 0 || !said.some(({ type }) => type === 'result');
      await playing('claude-code', work.folder, {
        lines: linesToSay(entries, isTold),
        // Before it says that a plan is approved, the app waits until it is in the mode for that
        answers: { set_permission_mode: {} },
        named: above?.uuid as string | undefined,
        end: { code: ended.code, byItself },
      });

      const { heard: hearing, sink } = listener();
      const settings = settingsOf(claudeCode.settings, { permissionMode: mode });
      const attached = above && 'a page';
      const turn = { ...PLAIN_TURN, cwd: work.folder, text: 'a question', attached, settings: () => settings };
      const heard = Object.assign(hearing, { running: await claudeCode.start(turn, sink) });
      await answerAsRecorded(heard, (id, request) => {
        const answer = answers.get(id);
        if (answer?.behavior === undefined) return undefined;
        const allows = answer.behavior === 'allow';
        if (request.kind === 'plan') {
          const named = answer.behavior === 'allow' && answer.updatedPermissions?.find((update) => update.type === 'setMode');
          if (named) settings.permissionMode = named.mode;
          return { kind: 'plan', decision: allows ? 'approve' : 'revise' };
        }
        if (request.kind === 'permission')
          return { kind: 'permission', choice: request.choices.find((each) => each.allows === allows)!.id };
        return { kind: 'question', answers: {} };
      });

      const { texts, thoughts, ...expected } = inLines(said, answers);
      expect(await heardIn(heard)).toEqual({ ...expected, late: [] });
      // One that could not go on with its session says of no model that it was used
      const result = said.findLast(({ type, modelUsage }) => type === 'result' && Object.keys(modelUsage as Line).length > 0);
      const byNow = result && usedBy(result);
      expect(heard.usage).toEqual(usageSince(used.get(valueOf('--resume')), byNow));
      if (byNow) used.set(result.session_id, byNow);
      expectWords(heard.text, texts);
      expectWords(heard.thinking, thoughts);
    }
    expect(problems).toEqual([]);
  });

  const reports = cases.flatMap(({ name, entries }) =>
    entries.flatMap(({ printed = '' }) => (printed.startsWith('## Context') ? [[name, printed] as const] : [])),
  );
  if (reports.length === 0) throw new Error('No case has it write how full a session is');

  it('has each command of its own offered, or left out on purpose', async () => {
    // Any time that it said what it has, and that was nothing of its user's or of a folder's
    const said = cases
      .flatMap(({ entries }) => entries.map((entry) => entry.said as Line | undefined))
      .find((line) => {
        const { commands } = ((line?.response as Line | undefined)?.response ?? {}) as Partial<Inventory>;
        return commands?.every(({ builtin }) => builtin);
      })!;
    await playing('claude-code', work.folder, {
      lines: [{ after: 'control_request', line: said }],
      answers: {},
      end: { code: 0, byItself: false },
    });
    const { skills } = await claudeCode.skillsIn(undefined, new AbortController().signal);
    expect(skills.map(({ name }) => name).sort()).toEqual(OFFERED);
  });

  it.each(reports)('has nothing left out of how full it writes that a session is: %s', (_, report) => {
    const { tokens, categories = [], lists = [] } = windowIn(report)!;
    // Each is rounded, to a hundred at the most
    const inCategories = categories.reduce((sum, each) => sum + each.tokens, 0);
    expect(Math.abs(inCategories - tokens)).toBeLessThanOrEqual(100 * categories.length);
    const rows = report.split('### ').flatMap((section) => {
      const [heading, ...lines] = section.split('\n');
      // One row says what is in them
      const items = lines.filter((line) => line.startsWith('| ')).length - 1;
      return heading === 'Estimated usage by category' || items < 0 ? [] : [items];
    });
    expect(lists.map(({ items }) => items.filter((item) => item.tokens > 0).length)).toEqual(rows);
  });
});
