// How Codex asks its model and is answered: OpenAI's Responses API, streamed. Its newer models call one tool, `exec`, with
// code that calls the others. Which way a model has shows in what it is offered.
import * as fs from 'node:fs';
import type { TurnImage } from '#features/agents/be/provider.ts';
import { fileIn, questionIn } from '../fake-agents/script.mjs';
import type { Protocol, SpokenAct } from './model.ts';
import { once, type Said, type Tools } from './play.ts';

type Content = { type: 'input_text' | 'output_text'; text: string } | { type: 'input_image'; image_url: string };

interface OfferedTool {
  type: string;
  name: string;
  description?: string;
  /** The space of names that it is in, where that is not the one it has by itself */
  namespace?: string;
  tools?: OfferedTool[];
}

type Item =
  | { type: 'message'; role: 'user' | 'developer' | 'assistant'; content: Content[] }
  | { type: 'function_call' | 'custom_tool_call'; call_id: string; name: string }
  | { type: 'function_call_output' | 'custom_tool_call_output'; call_id: string; output: string | Content[] }
  /** What one agent tells another: what that is, and the words sealed, though nothing seals them here */
  | {
      type: 'agent_message';
      content: Array<{ type: 'input_text'; text: string } | { type: 'encrypted_content'; encrypted_content: string }>;
    }
  /** Where its newer models are told of their tools */
  | { type: 'additional_tools'; tools: OfferedTool[] };

export interface OpenAIRequest {
  model: string;
  reasoning?: { effort?: string } | null;
  service_tier?: string;
  instructions?: string;
  input: Item[];
  tools?: OfferedTool[];
  client_metadata?: Record<string, string>;
}

/** What it is configured to ask with where a conversation is to be shortened, so that it is known from any other message */
export const COMPACT_PROMPT = 'Sum up what was said here';

const textIn = (content: string | Content[]) =>
  typeof content === 'string' ? content : content.flatMap((part) => (part.type === 'input_image' ? [] : [part.text])).join('\n');

const imagesIn = (content: Content[]): TurnImage[] =>
  content.flatMap((part) => {
    const [, mimeType, data] = (part.type === 'input_image' && /^data:([^;]+);base64,(.*)$/s.exec(part.image_url)) || [];
    return mimeType === undefined ? [] : [{ mimeType, data }];
  });

/** Whether the program put it among the user's words, which it does in tags or under a heading of its own */
const isOfProgram = (text: string) => /^\s*(<|# AGENTS\.md)/.test(text);

/** The tools that a request offers, each by itself */
function offeredIn({ tools = [], input }: OpenAIRequest): OfferedTool[] {
  const all = [...tools, ...input.flatMap((item) => (item.type === 'additional_tools' ? item.tools : []))];
  return all.flatMap((tool) =>
    tool.type === 'namespace'
      ? (tool.tools ?? []).map((each) => ({ ...each, ...(tool.name !== 'functions' && { namespace: tool.name }) }))
      : [tool],
  );
}

export const openai = (folder: string): Protocol<OpenAIRequest> => ({
  read(request, sent) {
    // The agent that decides in the user's place on what another one asks
    if (request.client_metadata?.['x-openai-subagent'] === 'guardian') return { says: '{"outcome":"allow"}' };
    const said: Said[] = [];
    const instructions = [request.instructions ?? ''];
    let beside: string[] = [];
    for (const item of request.input) {
      if (item.type === 'function_call' || item.type === 'custom_tool_call')
        said.push({ by: 'model', call: { id: item.call_id, tool: item.name } });
      else if (item.type === 'function_call_output' || item.type === 'custom_tool_call_output')
        said.push({ by: 'tool', answers: item.call_id, text: textIn(item.output), failed: false });
      // What an agent that was started is to do. All that was said before was said to the one that started it
      else if (item.type === 'agent_message') {
        const [about, words] = item.content;
        if (about.type === 'input_text' && about.text.startsWith('Message Type: NEW_TASK') && words?.type === 'encrypted_content')
          said.push({ by: 'user', text: words.encrypted_content, images: [] });
      } else if (item.type === 'message' && item.role === 'assistant') beside = [];
      else if (item.type === 'message' && item.role === 'developer') instructions.push(textIn(item.content));
      else if (item.type === 'message') {
        const texts = item.content.filter((part) => part.type !== 'input_image');
        const words = texts.filter(({ text }) => !isOfProgram(text));
        const images = imagesIn(item.content);
        beside.push(textIn(texts.filter((part) => !words.includes(part))));
        if (words.length + images.length > 0) said.push({ by: 'user', text: textIn(words), images });
      }
    }
    const last = said.at(-1);
    const sumsUp = last?.by === 'user' && last.text.trim() === COMPACT_PROMPT;
    return {
      at: {
        said: sumsUp ? said.slice(0, -1) : said,
        instructions: instructions.join('\n'),
        hasTools: offeredIn(request).length > 0,
        sumsUp,
        beside: beside.join('\n'),
        cwd: folder,
      },
      tools: toolsFor(folder, sent),
    };
  },

  on: ({ model, reasoning, service_tier: speed }) => ({ model, effort: reasoning?.effort, speed }),

  async *write(acts, { request, isFull, id }) {
    yield { type: 'response.created', response: { id: `resp_${id}` } };
    const uses: Array<Extract<SpokenAct, { uses: string }>> = [];
    let index = 0;
    let output = 0;
    let thought = 0;
    for await (const act of acts) {
      if ('uses' in act) {
        uses.push(act);
        continue;
      }
      const item_id = `item_${id}_${index++}`;
      const said = 'says' in act ? act.says : act.thinks;
      const words = said.split(/(?<= )/);
      output += words.length;
      if ('says' in act) {
        const message = (text: string) => ({ type: 'message', role: 'assistant', id: item_id, content: [{ type: 'output_text', text }] });
        yield { type: 'response.output_item.added', item: message('') };
        for (const delta of words) yield { type: 'response.output_text.delta', item_id, delta };
        yield { type: 'response.output_item.done', item: message(said) };
      } else {
        thought += words.length;
        const reasoning = (...summary: object[]) => ({ type: 'reasoning', id: item_id, summary, encrypted_content: 'sealed' });
        yield { type: 'response.output_item.added', item: reasoning() };
        yield { type: 'response.reasoning_summary_part.added', item_id, summary_index: 0 };
        for (const delta of words) yield { type: 'response.reasoning_summary_text.delta', item_id, summary_index: 0, delta };
        yield { type: 'response.output_item.done', item: reasoning({ type: 'summary_text', text: said }) };
      }
    }
    for (const item of callsOf(uses, offeredIn(request))) yield { type: 'response.output_item.done', item };
    const input = isFull ? 180_000 : 120;
    yield {
      type: 'response.completed',
      response: {
        id: `resp_${id}`,
        usage: {
          input_tokens: input,
          input_tokens_details: { cached_tokens: isFull ? 0 : 20 },
          output_tokens: output,
          output_tokens_details: { reasoning_tokens: thought },
          total_tokens: input + output,
        },
      },
    };
  },

  refusal: (message) => ({ error: { message, type: 'invalid_request_error', param: null, code: null } }),
});

/** Calls the tools that are offered by themselves so, and all others at once from code */
function callsOf(uses: Array<Extract<SpokenAct, { uses: string }>>, offered: OfferedTool[]): object[] {
  const direct = uses.flatMap(({ uses: name, input, id: call_id }): object[] => {
    const tool = offered.find((each) => each.name === name);
    if (!tool) return [];
    const within = tool.namespace && { namespace: tool.namespace };
    if (typeof input === 'string') return [{ type: 'custom_tool_call', call_id, name, ...within, input }];
    return [{ type: 'function_call', call_id, name, ...within, arguments: JSON.stringify(input) }];
  });
  const nested = uses.filter(({ uses: name }) => !offered.some((each) => each.name === name));
  if (nested.length === 0) return direct;
  const exec = offered.find(({ name }) => name === 'exec');
  if (!exec) throw new Error(`It is not offered ${nested.map(({ uses: name }) => name).join(', ')}`);
  /** What code calls it: with the space of names that it is in before it, as the description of `exec` has it */
  const nameOf = (name: string) => new RegExp(`\\w*${name}(?=\\()`).exec(exec.description ?? '')?.[0] ?? name;
  const calls = nested.map(({ uses: name, input }) => `tools.${nameOf(name)}(${JSON.stringify(input)})`);
  // It gives a script back before it is over where that takes long, as it does while its user is asked
  const input = [`// @exec: {"yield_time_ms": 600000}`, `for (const done of await Promise.all([${calls.join(', ')}])) text(done);`].join(
    '\n',
  );
  return [...direct, { type: 'custom_tool_call', call_id: nested[0].id, name: 'exec', input }];
}

const toolsFor = (folder: string, sent: string): Tools => ({
  read: once((words) => [{ uses: 'exec_command', input: { cmd: `cat ${words}` } }]),
  // It asks only for what it says that it can not do within its sandbox
  run: once((words) =>
    words.split(' & ').map((cmd) => ({
      uses: 'exec_command',
      input: { cmd, sandbox_permissions: 'require_escalated', justification: 'May it run?' },
    })),
  ),
  make: once((words) => {
    const { file, content } = fileIn(words, folder);
    return [{ uses: 'exec_command', input: { cmd: `echo ${content.trim()} > ${file}` } }];
  }),
  write: once((words) => [{ uses: 'apply_patch', input: patchFor(words, folder) }]),
  ask({ words, answers: [answer] }) {
    if (answer) {
      const chosen = answersIn(answer.text);
      return chosen.length > 0 ? [{ says: `You chose ${chosen.join(', ')}.` }] : [];
    }
    const { question, options } = questionIn(words);
    const choices = options.map((label) => ({ label, description: `Take ${label}` }));
    return [{ uses: 'request_user_input', input: { questions: [{ id: 'choice', header: 'A choice', question, options: choices }] } }];
  },
  // The plan is a part of what it says. That it may be carried out is said in another turn
  plan: ({ words }) => [{ says: `<proposed_plan>\n${words}\n</proposed_plan>` }, { ends: true }],
  delegate({ words, before, answers }) {
    if (before.length > 1) return [];
    // Which of the two sets of tools for it a model has, shows in what they are described with
    const isNamed = sent.includes('task_name');
    if (before.length === 0) return [{ uses: 'spawn_agent', input: { message: words, ...(isNamed && { task_name: 'a_step' }) } }];
    const [, agent] = /"agent_id\W+([\w-]+)/.exec(answers[0].text) ?? [];
    return [{ uses: 'wait_agent', input: isNamed ? {} : { targets: [agent] } }];
  },
  use: once((words) => {
    const [tool, ...input] = words.split(' ');
    return [{ uses: tool, input: JSON.parse(input.join(' ') || '{}') as Record<string, unknown> }];
  }),
});

function answersIn(text: string): string[] {
  try {
    return (JSON.parse(text) as { answers: { choice?: { answers: string[] } } }).answers.choice?.answers ?? [];
  } catch {
    // It says in words why the user could not be asked
    return [];
  }
}

/** What has its tool for that write a file: anew, or in the place of all that is in it */
function patchFor(words: string, folder: string): string {
  const [name] = words.split(' ');
  const { file, content } = fileIn(words, folder);
  const added = content
    .trimEnd()
    .split('\n')
    .map((line) => `+${line}`);
  const lines = fs.existsSync(file)
    ? [
        `*** Update File: ${name}`,
        '@@',
        ...fs
          .readFileSync(file, 'utf8')
          .trimEnd()
          .split('\n')
          .map((line) => `-${line}`),
        ...added,
      ]
    : [`*** Add File: ${name}`, ...added];
  return ['*** Begin Patch', ...lines, '*** End Patch'].join('\n');
}
