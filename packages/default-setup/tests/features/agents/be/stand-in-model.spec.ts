// The stand-in for a model that the real programs talk to in a recording (`tests/_support/real-agents`). Two small programs
// ask it here as Claude Code and Codex do, by their makers' documentation: each sends the whole conversation every time, does
// what it is told to with its tools, and sends what came of that.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import type { TurnImage } from '#features/agents/be/provider.ts';
import { startModel, type ModelEvent, type StandInModel } from '../../../_support/real-agents/model.ts';
import { COMPACT_PROMPT } from '../../../_support/real-agents/openai.ts';

let folder: string;
let model: StandInModel;
let noted: object[];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'project-'));
  noted = [];
  model = await startModel(folder, (entry) => noted.push(entry));
});
afterEach(async () => {
  model.close();
  await rm(folder, { recursive: true });
});

/** What a tool was called with, as far as it is looked at here */
interface ToolInput {
  /** What is run, as each of the two has it */
  command?: string;
  cmd?: string;
  questions?: object[];
}

/** What a tool answers, by its name and what it was called with */
type Act = (tool: string, input: ToolInput) => string | { no: string };

interface Told {
  images?: TurnImage[];
  instructions?: string;
  /** What the program itself puts beside the message */
  beside?: string;
  /** Another agent says it, and not the user: a task for the one that it started, or anything else */
  byAgent?: 'NEW_TASK' | 'MESSAGE';
}

interface Program {
  /** Says something to the model, and does what it says until it uses no tool. Gives all of its answers together */
  tell(text: string, over?: Told): Promise<Answers>;
  /** Has it sum the conversation up, which that takes the place of */
  shorten(): Promise<string>;
}

interface Answers {
  said: string[];
  thought: string[];
  /** In how many pieces it came */
  pieces: number;
  used: Array<[tool: string, input: ToolInput | string]>;
  /** The tokens it says each answer took: what it was sent, what it wrote, and how much of that it thought */
  tokens: Array<[sent: number, written: number, thought: number]>;
}

/** Asks for an answer, and gives the pieces it comes in */
async function asked<Piece extends ModelEvent>(path: string, body: object): Promise<Piece[]> {
  const response = await fetch(`${model.url}${path}`, { method: 'POST', body: JSON.stringify(body) });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${(JSON.parse(text) as { error: { message: string } }).error.message}`);
  return text
    .split('\n\n')
    .filter(Boolean)
    .map((piece) => JSON.parse(piece.split('\ndata: ')[1]) as Piece);
}

/** What Claude Code reads of an answer, each field where the kind of piece has it */
interface ClaudePiece extends ModelEvent {
  index: number;
  content_block: ClaudeBlock;
  delta: { type: string; text: string; thinking: string; partial_json: string; stop_reason: string };
  message: { usage: { input_tokens: number } };
  usage: { output_tokens: number; output_tokens_details: { thinking_tokens: number } };
}

interface ClaudeBlock {
  type: string;
  text: string;
  thinking: string;
  id: string;
  name: string;
  input: ToolInput;
}

/** What Codex reads of one */
interface CodexPiece extends ModelEvent {
  item: CodexItem;
  item_id: string;
  delta?: string;
  response: { usage: { input_tokens: number; output_tokens: number; output_tokens_details: { reasoning_tokens: number } } };
}

interface CodexItem {
  type: string;
  id?: string;
  role?: string;
  content?: Array<{ type: string; text?: string }>;
  summary?: Array<{ text: string }>;
  call_id?: string;
  name?: string;
  namespace?: string;
  /** What a tool is called with: a text of its own kind, or JSON */
  input?: string;
  arguments?: string;
}

const nothing = (): Answers => ({ said: [], thought: [], pieces: 0, used: [], tokens: [] });

function claudeCode(act: Act = () => 'done', { tools = [{ name: 'Bash' }] } = {}): Program {
  let messages: Array<{ role: string; content: string | object[] }> = [];
  async function goOn(system: string, answers = nothing()): Promise<Answers> {
    const events = await asked<ClaudePiece>('/v1/messages', { model: 'a-model', stream: true, system, messages, tools });
    const content: ClaudeBlock[] = [];
    for (const { type, index, content_block, delta } of events) {
      if (type === 'content_block_start') content.push({ ...content_block });
      if (type !== 'content_block_delta') continue;
      answers.pieces++;
      if (delta.type === 'text_delta') content[index].text += delta.text;
      if (delta.type === 'thinking_delta') content[index].thinking += delta.thinking;
      if (delta.type === 'input_json_delta') content[index].input = JSON.parse(delta.partial_json) as ToolInput;
    }
    const { usage } = events[0].message;
    const end = events.at(-2)!;
    answers.tokens.push([usage.input_tokens, end.usage.output_tokens, end.usage.output_tokens_details.thinking_tokens]);
    messages.push({ role: 'assistant', content });
    for (const { type, text, thinking } of content) {
      if (type === 'text') answers.said.push(text);
      if (type === 'thinking') answers.thought.push(thinking);
    }
    const uses = content.filter(({ type }) => type === 'tool_use');
    expect(end.delta.stop_reason).toBe(uses.length > 0 ? 'tool_use' : 'end_turn');
    if (uses.length === 0) return answers;
    const results = uses.map(({ id, name, input }) => {
      answers.used.push([name, input]);
      const answer = act(name, input);
      const isNo = typeof answer === 'object';
      return { type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: isNo ? answer.no : answer }], is_error: isNo };
    });
    messages.push({ role: 'user', content: results });
    if (usage.input_tokens > 160_000) await program.shorten();
    return goOn(system, answers);
  }
  const program: Program = {
    tell(text, { images = [], instructions = '', beside } = {}) {
      const pictures = images.flatMap(({ mimeType, data }) => [
        { type: 'image', source: { type: 'base64', media_type: mimeType, data } },
        { type: 'text', text: '[Image: source: /me/image.png]' },
      ]);
      const added = beside === undefined ? [] : [{ type: 'text', text: `<system-reminder>${beside}</system-reminder>` }];
      messages.push({ role: 'user', content: [{ type: 'text', text }, ...pictures, ...added] });
      return goOn(`You are a program. ${instructions}`);
    },
    async shorten() {
      messages.push({ role: 'user', content: 'Your task is to write a summary of the conversation so far.' });
      const { said } = await goOn('You sum up');
      messages = [{ role: 'user', content: `This goes on from before. What was said:\n${said[0]}` }];
      return said[0];
    },
  };
  return program;
}

const EXEC = {
  type: 'custom',
  name: 'exec',
  description: 'declare const tools: { exec_command(args: {}): Promise<unknown>; crew__spawn_agent(args: { task_name: string }): any',
};
const ITSELF = [
  { type: 'function', name: 'exec_command' },
  { type: 'custom', name: 'apply_patch' },
];
const ASKS = { type: 'function', name: 'request_user_input' };
const CREW = { type: 'namespace', name: 'crew', tools: ['spawn_agent', 'wait_agent'].map((name) => ({ type: 'function', name })) };

/** With `code`, its model has one tool that runs what it writes, and is told of it as the newer ones are */
function codex(act: Act = () => 'done', { code = false, about = {} as Record<string, string> } = {}): Program {
  const tools = code ? [{ type: 'additional_tools', tools: [{ type: 'namespace', name: 'functions', tools: [EXEC, ASKS] }] }] : [];
  let input: Array<CodexItem | { type: string; call_id: string; output: string | object[] } | ReturnType<typeof fromAgent>> = [];
  const message = (role: string, text: string, ...more: Array<{ type: string }>) => ({
    type: 'message',
    role,
    content: [{ type: 'input_text', text }, ...more],
  });
  const fromAgent = (kind: NonNullable<Told['byAgent']>, text: string) => ({
    type: 'agent_message',
    content: [
      { type: 'input_text', text: `Message Type: ${kind}\nTask name: /root/a_step\nSender: /root\nPayload:\n` },
      { type: 'encrypted_content', encrypted_content: text },
    ],
  });
  const answerOf = (name: string, given: ToolInput) => {
    const answer = act(name, given);
    return typeof answer === 'object' ? answer.no : answer;
  };
  /** Runs the code of a call as the program does: with its tools at hand, and what it says as the answer */
  async function run(source: string, answers: Answers): Promise<string> {
    const lines: string[] = [];
    const nested = new Proxy(
      {},
      {
        get: (_, name: string) => async (given: ToolInput) => {
          answers.used.push([name, given]);
          return answerOf(name, given);
        },
      },
    );
    const AsyncFunction = (async () => {}).constructor as new (...args: string[]) => (...given: unknown[]) => Promise<void>;
    await new AsyncFunction('tools', 'text', source)(nested, (line: string) => lines.push(line));
    return lines.join('\n');
  }
  async function goOn(instructions: string, answers = nothing()): Promise<Answers> {
    const body = { model: 'a-model', stream: true, client_metadata: about, ...(!code && { instructions, tools: [...ITSELF, ASKS, CREW] }) };
    const before = [...tools, ...(code ? [message('developer', instructions)] : [])];
    const events = await asked<CodexPiece>('/v1/responses', { ...body, input: [...before, ...input] });
    const written: Record<string, string> = {};
    for (const { type, item, item_id, delta } of events) {
      if (delta !== undefined) {
        answers.pieces++;
        written[item_id] = (written[item_id] ?? '') + delta;
      }
      if (type !== 'response.output_item.done') continue;
      input.push(item);
      const text = item.content?.[0].text ?? item.summary?.[0].text ?? '';
      if (item.type === 'message') answers.said.push(text);
      if (item.type === 'reasoning') answers.thought.push(text);
      if (text) expect(written[item.id!]).toBe(text);
    }
    const { usage } = events.at(-1)!.response;
    answers.tokens.push([usage.input_tokens, usage.output_tokens, usage.output_tokens_details.reasoning_tokens]);
    const calls = events.flatMap(({ type, item }) => (type === 'response.output_item.done' && item.call_id ? [item] : []));
    if (calls.length === 0) return answers;
    for (const { type, call_id, name = '', namespace, input: words, arguments: given } of calls) {
      expect(namespace, 'the space of names that a tool is in').toBe(name.endsWith('_agent') ? CREW.name : undefined);
      let output: string;
      if (name === 'exec') output = await run(words!, answers);
      else {
        const used = given === undefined ? words! : (JSON.parse(given) as ToolInput);
        answers.used.push([name, used]);
        output = answerOf(name, typeof used === 'string' ? {} : used);
      }
      input.push({ type: `${type}_output`, call_id: call_id!, output: code ? [{ type: 'input_text', text: output }] : output });
    }
    if (usage.input_tokens > 160_000) await program.shorten();
    return goOn(instructions, answers);
  }
  const program: Program = {
    tell(text, { images = [], instructions = '', beside, byAgent } = {}) {
      if (input.length === 0) input.push(message('user', '<environment_context>\n  <cwd>/work</cwd>\n</environment_context>'));
      if (beside !== undefined) input.push(message('user', `# AGENTS.md instructions for /work\n\n${beside}`));
      const pictures = images.map(({ mimeType, data }) => ({ type: 'input_image', image_url: `data:${mimeType};base64,${data}` }));
      input.push(byAgent ? fromAgent(byAgent, text) : message('user', text, ...pictures));
      return goOn(`You are a program. ${instructions}`);
    },
    async shorten() {
      input.push(message('user', COMPACT_PROMPT));
      const { said } = await goOn('You sum up');
      // It keeps what the user said as well
      input = [
        ...input.filter((item) => 'role' in item && item.role === 'user').slice(0, -1),
        message('user', `What another model wrote down:\n${said[0]}`),
      ];
      return said[0];
    },
  };
  return program;
}

const PROGRAMS: Array<[string, (act?: Act) => Program]> = [
  ['Claude Code', claudeCode],
  ['Codex', codex],
  ['Codex, whose model calls its tools from code', (act) => codex(act, { code: true })],
];

describe.each(PROGRAMS)('asked as by %s', (_, program) => {
  /** The commands it had run, each with what it was run by */
  const commandsIn = ({ used }: Answers) => used.map(([, input]) => (typeof input === 'string' ? input : (input.command ?? input.cmd)));

  it('says and thinks what the script has it, in pieces, and what that took', async () => {
    const { said, thought, pieces, tokens } = await program().tell('think how hard is it then say one then say two three');
    expect({ said, thought }).toEqual({ said: ['one', 'two three'], thought: ['how hard is it'] });
    expect(pieces).toBeGreaterThanOrEqual(7);
    expect(tokens).toEqual([[expect.any(Number), 7, 4]]);
  });

  it('has the tools of a step used all at once, and goes on from there once it is told what came of them', async () => {
    // What a tool answers is no script, though it may read as one
    const answers = await program((_tool, { command, cmd }) => `say ${command ?? cmd}`).tell(
      'say first then run one & two then run three then say done',
    );
    expect(commandsIn(answers)).toEqual(['one', 'two', 'three']);
    expect(answers.said).toEqual(['first', 'done']);
    expect(answers.tokens).toHaveLength(3);
  });

  it('has a step be over that its tool was refused for', async () => {
    expect((await program(() => ({ no: 'You may not' })).tell('run one then say done')).said).toEqual(['done']);
  });

  it('knows from the conversation what it was told, and what stood beside it', async () => {
    const one = program();
    await one.tell('say one');
    await one.tell('Someone said: two\n\nrun two');
    expect((await one.tell('recall')).said).toEqual(['I was told: say one | run two | recall']);
    const given = {
      instructions: 'Be kind.\nTake your time.',
      beside: 'Mind the gap.',
      images: [{ mimeType: 'image/png', data: Buffer.from('dots').toString('base64') }],
    };
    // What stood in a message above its script is known as well, and no script is
    const rules = ['Be kind', 'Hurry up', 'Take your time', 'Mind the gap', 'said: two', 'run two'];
    expect((await one.tell(`look then rules ${rules.join(' & ')}`, given)).said).toEqual([
      'I was shown: image/png of 4 bytes',
      'My rules: Be kind, Take your time, Mind the gap, said: two',
    ]);
    expect((await one.tell('rules Mind the gap then look')).said).toEqual(['My rules: none', 'I was shown: nothing']);
  });

  it('says to what is no script that it heard it, or what the spec has it say, or refuses to', async () => {
    expect((await program().tell('What is\nthis?')).said).toEqual(['I heard: this?']);
    model.answerWith('feat: a thing');
    expect((await program().tell('What is this?')).said).toEqual(['feat: a thing']);
    model.refuseWith('the model is overloaded');
    await expect(program().tell('What is this?')).rejects.toThrow('400 the model is overloaded');
  });

  it('refuses to answer once where the script says so, with a status or with nothing, and for good where it fails', async () => {
    const refused = (text: string) =>
      program()
        .tell(text)
        .then(
          () => 'answered',
          ({ message }: Error) => message,
        );
    expect(await refused('again 529 then say one')).toBe('529 Ask me again');
    expect(await refused('again 529 then say one')).toBe('answered');
    expect(await refused('run one then again nothing then say one')).toBe('fetch failed');
    for (let time = 0; time < 2; time++) expect(await refused('fail the model is overloaded')).toBe('400 the model is overloaded');
    expect(await refused('say one then fail at it')).toContain('A model can refuse only what it has not begun to answer');
    expect(await refused('mumble')).toBe('400 No program can be had to `mumble` by its model');
  });

  it('sums up how much was said', async () => {
    const one = program();
    for (const text of ['say one', 'say two']) await one.tell(text);
    expect(await one.shorten()).toBe('A summary of 2 messages');
    expect((await one.tell('recall')).said).toEqual(['I was told: A summary of 2 messages | recall']);
  });

  it('has the conversation shortened in the middle of a script, and goes on with the rest of it', async () => {
    model.release('shorten');
    const answers = await program().tell('say one then run one then shorten then say two then run two then say three');
    expect(answers.said).toEqual(['one', 'two', 'three']);
    expect(commandsIn(answers)).toEqual(['one', 'two']);
    const sumsUp = [{ waits: 'shorten' }, { says: 'A summary of 1 messages\nsay two then run two then say three' }];
    expect(noted).toContainEqual(expect.objectContaining({ does: sumsUp }));
  });

  it('waits until it is let go on, and no longer than somebody listens', async () => {
    const waiting = program().tell('wait go then say one');
    await settles(() => expect(noted).toHaveLength(1));
    model.release('go');
    expect((await waiting).said).toEqual(['one']);
    expect((await program().tell('wait go then say two')).said).toEqual(['two']);
    model.hold('go');
    const again = program().tell('wait go then say three');
    await settles(() => expect(noted).toHaveLength(3));
    model.hold('go');
    model.release('go');
    expect((await again).said).toEqual(['three']);
    model.hold('go');
    const last = program().tell('wait go then say four');
    await settles(() => expect(noted).toHaveLength(4));
    model.close();
    await expect(last).rejects.toThrow();
  });
});

describe('asked as by Claude Code', () => {
  const ask = (asked: object[]) => (_tool: string, input: ToolInput) => {
    asked.push(...input.questions!);
    return 'User has answered your questions: "Which colour?"="blue". You can now continue.';
  };

  it('has a file read before it is written over, and a new one written at once', async () => {
    await writeFile(join(folder, 'old.txt'), 'before\n');
    const { used } = await claudeCode().tell('write old.txt after then write new.txt some words');
    expect(used).toEqual([
      ['Read', { file_path: join(folder, 'old.txt') }],
      ['Write', { file_path: join(folder, 'old.txt'), content: 'after\n' }],
      ['Write', { file_path: join(folder, 'new.txt'), content: 'some words\n' }],
    ]);
  });

  it('asks the user, and says what they chose', async () => {
    const questions: object[] = [];
    expect((await claudeCode(ask(questions)).tell('ask Which colour? red, blue then say done')).said).toEqual(['You chose blue.', 'done']);
    expect(questions).toMatchObject([{ question: 'Which colour?', options: [{ label: 'red' }, { label: 'blue' }] }]);
  });

  it('writes a plan down where it is told to before it shows it, and does what it is told instead', async () => {
    const answers = ['written', { no: 'The user says no:\nplan two storeys then say higher' }, 'written', 'Approved'];
    const beside = 'You plan. Write it to /me/.claude/plans/a-house.md with your tools.';
    const { used, said } = await claudeCode(() => answers.shift()!).tell('plan one storey then say built', { beside });
    expect(used).toEqual([
      ['Write', { file_path: '/me/.claude/plans/a-house.md', content: 'one storey' }],
      ['ExitPlanMode', { plan: 'one storey' }],
      ['Write', { file_path: '/me/.claude/plans/a-house.md', content: 'two storeys' }],
      ['ExitPlanMode', { plan: 'two storeys' }],
    ]);
    expect(said).toEqual(['higher']);
    expect((await claudeCode(() => ({ no: 'No.' })).tell('plan a house then say built')).said).toEqual([]);
  });

  it('says which files came with a message that names them', async () => {
    await writeFile(join(folder, 'notes.txt'), 'hunter2\n');
    const one = claudeCode();
    expect((await one.tell('look @notes.txt @gone.txt', { beside: '1\thunter2' })).said).toEqual(['I was shown: notes.txt']);
    expect((await one.tell('look @notes.txt')).said).toEqual(['I was shown: nothing']);
  });

  it('works in the worktree that its program made', async () => {
    const own = join(folder, '.claude', 'worktrees', 'brave-otter');
    const { used } = await claudeCode().tell('write a.txt one', { instructions: `You work in ${own}.` });
    expect(used).toMatchObject([['Write', { file_path: join(own, 'a.txt') }]]);
  });

  it('answers at once what has no tool, whatever stands in it', async () => {
    expect((await claudeCode(undefined, { tools: [] }).tell('run one')).said).toEqual(['I heard: run one']);
  });
});

describe('asked as by Codex', () => {
  it('has a file written by a patch: a new one, and one in the place of what was there', async () => {
    await writeFile(join(folder, 'old.txt'), 'before\nand after\n');
    for (const code of [false, true]) {
      const { used } = await codex(undefined, { code }).tell('write old.txt words then write ../new.txt some words');
      expect(used).toEqual([
        ['apply_patch', '*** Begin Patch\n*** Update File: old.txt\n@@\n-before\n-and after\n+words\n*** End Patch'],
        ['apply_patch', '*** Begin Patch\n*** Add File: ../new.txt\n+some words\n*** End Patch'],
      ]);
    }
  });

  it('asks the user, and says what they chose, or nothing where they could not be asked', async () => {
    const answers = { choice: { answers: ['None of the above', 'user_note: green'] } };
    for (const code of [false, true]) {
      const one = codex(() => JSON.stringify({ answers }), { code });
      const { used, said } = await one.tell('ask Which colour? red, blue then say done');
      expect(used).toMatchObject([['request_user_input', { questions: [{ id: 'choice', question: 'Which colour?' }] }]]);
      expect(said).toEqual(['You chose None of the above, user_note: green.', 'done']);
    }
    expect((await codex(() => 'request_user_input is unavailable in Default mode').tell('ask Which? a, b then say done')).said).toEqual([
      'done',
    ]);
  });

  it('says its plan, and carries it out once the next message approves it', async () => {
    const one = codex();
    expect((await one.tell('plan a house then run one then say built')).said).toEqual(['<proposed_plan>\na house\n</proposed_plan>']);
    const { used, said } = await one.tell('Approved. Implement the plan now.');
    expect(used).toHaveLength(1);
    expect(said).toEqual(['built']);
  });

  it('has an agent do a step and waits for it, with the tools that a model has for that', async () => {
    const older = await codex(() => '{"agent_id":"1b2c-3d","nickname":"Ada"}').tell('delegate run one then say done');
    expect(older.used).toEqual([
      ['spawn_agent', { message: 'run one' }],
      ['wait_agent', { targets: ['1b2c-3d'] }],
    ]);
    expect(older.said).toEqual(['done']);
    const newer = await codex(() => '{"task_name":"/root/a_step"}', { code: true }).tell('delegate run one then say done');
    expect(newer.used).toEqual([
      ['crew__spawn_agent', { message: 'run one', task_name: 'a_step' }],
      ['wait_agent', {}],
    ]);
    expect(newer.said).toEqual(['done']);
  });

  it('does what the agent that started it tells it to, whatever that one was told, and nothing for what else it says', async () => {
    const one = codex();
    await one.tell('run one then say done');
    const { used, said } = await one.tell('run two then say built', { byAgent: 'NEW_TASK' });
    expect(used).toMatchObject([['exec_command', { cmd: 'two' }]]);
    expect(said).toEqual(['built']);
    expect((await one.tell('run three', { byAgent: 'MESSAGE' })).used).toEqual([]);
    expect((await one.tell('recall')).said).toEqual(['I was told: run one then say done | run two then say built | recall']);
  });

  it('allows whatever it is asked to decide on in the place of the user', async () => {
    const { said } = await codex(undefined, { about: { 'x-openai-subagent': 'guardian' } }).tell('May it?\nrun one');
    expect(said).toEqual(['{"outcome":"allow"}']);
  });
});

it('lets nothing through to anywhere else, and notes what was tried', async () => {
  const { port } = new URL(model.url);
  const reached = (options: object) =>
    new Promise((resolve) => {
      const sent = request({ host: '127.0.0.1', port, ...options });
      sent.on('response', ({ statusCode }) => resolve(statusCode));
      sent.on('connect', ({ statusCode }, socket) => {
        socket.destroy();
        resolve(statusCode);
      });
      sent.end();
    });
  expect(await reached({ method: 'CONNECT', path: 'example.com:443' })).toBe(403);
  expect(await reached({ path: 'http://example.com/a?b=c' })).toBe(403);
  expect(await reached({ path: '/v1/models' })).toBe(404);
  expect(await reached({ path: '/v1/messages/count_tokens', method: 'POST' })).toBe(200);
  expect(noted).toEqual([{ reached: 'example.com:443' }, { reached: 'http://example.com' }, { askedFor: 'GET /v1/models' }]);
});
