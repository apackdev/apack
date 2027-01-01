// How Claude Code asks its model and is answered: Anthropic's Messages API, streamed
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { TurnImage } from '#features/agents/be/provider.ts';
import { fileIn, questionIn } from '../fake-agents/script.mjs';
import type { ModelEvent, Protocol } from './model.ts';
import { once, SUMMARY, type Said, type Tools } from './play.ts';

type Block =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { media_type: string; data: string } }
  | { type: 'tool_use'; id: string; name: string }
  | { type: 'tool_result'; tool_use_id: string; content?: string | Block[]; is_error?: boolean };

export interface AnthropicRequest {
  model: string;
  output_config?: { effort?: string };
  speed?: string;
  system?: string | Block[];
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string | Block[] }>;
  tools?: Array<{ name: string }>;
}

const blocksOf = (content: string | Block[] = ''): Block[] => (typeof content === 'string' ? [{ type: 'text', text: content }] : content);
const textIn = (blocks: Block[]) => blocks.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');

/** What it says itself among the user's words, but for what it has tags around: that a turn was stopped, where an image lies */
const ITS_OWN = ['Request interrupted', 'Image: source: ', 'Your previous response had no visible output'];
/** Whether the program put it among the user's words */
const isOfProgram = (text: string) => /^\s*</.test(text) || ITS_OWN.some((words) => text.startsWith(`[${words}`));

/** For a program that works in `folder`, or in a worktree of its own below it */
export const anthropic = (folder: string): Protocol<AnthropicRequest> => ({
  read({ system, messages, tools = [] }, sent) {
    const said: Said[] = [];
    const instructions = [textIn(blocksOf(system))];
    let beside: string[] = [];
    for (const { role, content } of messages) {
      const blocks = blocksOf(content);
      if (role === 'system') instructions.push(textIn(blocks));
      if (role === 'assistant') beside = [];
      const images: TurnImage[] = blocks.flatMap((block) =>
        block.type === 'image' ? [{ mimeType: block.source.media_type, data: block.source.data }] : [],
      );
      /** What its user said with it: what was told in lines above it comes with it, in blocks before */
      const words: string[] = [];
      for (const block of blocks) {
        if (block.type === 'tool_use') said.push({ by: 'model', call: { id: block.id, tool: block.name } });
        else if (block.type === 'tool_result')
          said.push({ by: 'tool', answers: block.tool_use_id, text: textIn(blocksOf(block.content)), failed: block.is_error === true });
        else if (role === 'user' && block.type === 'text') (isOfProgram(block.text) ? beside : words).push(block.text);
      }
      if (words.length > 0) said.push({ by: 'user', text: words.join('\n'), images });
    }
    const last = said.at(-1);
    // Its program asks for that in a message as any other, and speaks of a summary where it goes on from one as well
    const sumsUp = last?.by === 'user' && /\bsummary\b/i.test(last.text) && !SUMMARY.test(last.text);
    const [, worktree] = sent.split(`${folder}/.claude/worktrees/`, 2).map((after) => /^[\w-]+/.exec(after)?.[0]);
    const cwd = worktree ? path.join(folder, '.claude', 'worktrees', worktree) : folder;
    return {
      at: {
        said: sumsUp ? said.slice(0, -1) : said,
        instructions: instructions.join('\n'),
        hasTools: tools.length > 0,
        sumsUp,
        beside: beside.join('\n'),
        cwd,
      },
      tools: toolsFor(sent, cwd),
    };
  },

  on: ({ model, output_config: { effort } = {}, speed }) => ({ model, effort, speed }),

  async *write(acts, { request: { model }, isFull, id }) {
    const usage = isFull
      ? { input_tokens: 180_000, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
      : { input_tokens: 100, cache_creation_input_tokens: 5, cache_read_input_tokens: 20 };
    const starts: ModelEvent = {
      type: 'message_start',
      message: {
        id: `msg_${id}`,
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { ...usage, output_tokens: 0 },
      },
    };
    let index = 0;
    let words = 0;
    let thought = 0;
    let stop_reason = 'end_turn';
    for await (const act of acts) {
      if (index === 0) yield starts;
      let content_block: object;
      let deltas: object[];
      if ('uses' in act) {
        content_block = { type: 'tool_use', id: act.id, name: act.uses, input: {} };
        deltas = [{ type: 'input_json_delta', partial_json: JSON.stringify(act.input) }];
        stop_reason = 'tool_use';
      } else {
        const said = 'says' in act ? act.says : act.thinks;
        const kind = 'says' in act ? 'text' : 'thinking';
        const length = said.split(' ').length;
        words += length;
        if (kind === 'thinking') thought += length;
        content_block = { type: kind, [kind]: '' };
        deltas = said.split(/(?<= )/).map((word) => ({ type: `${kind}_delta`, [kind]: word }));
        if (kind === 'thinking') deltas.push({ type: 'signature_delta', signature: 'signed' });
      }
      yield { type: 'content_block_start', index, content_block };
      for (const delta of deltas) yield { type: 'content_block_delta', index, delta };
      yield { type: 'content_block_stop', index };
      index++;
    }
    if (index === 0) yield starts;
    const written = { output_tokens: words, output_tokens_details: { thinking_tokens: thought } };
    yield { type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: written };
    yield { type: 'message_stop' };
  },

  refusal: (message) => ({ type: 'error', error: { type: 'invalid_request_error', message } }),
});

const toolsFor = (sent: string, cwd: string): Tools => ({
  read: once((words) => [{ uses: 'Read', input: { file_path: path.resolve(cwd, words) } }]),
  fetch: once((words) => words.split(' & ').map((url) => ({ uses: 'WebFetch', input: { url, prompt: 'What does it say?' } }))),
  run: once((words) => words.split(' & ').map((command) => ({ uses: 'Bash', input: { command, description: 'A command' } }))),
  make: once((words) => {
    const { file, content } = fileIn(words, cwd);
    return [{ uses: 'Bash', input: { command: `echo ${content.trim()} > ${file}`, description: 'A command' } }];
  }),
  write({ words, before }) {
    if (before.some(({ tool }) => tool === 'Write')) return [];
    const { file: file_path, content } = fileIn(words, cwd);
    // It may write over no file that it has not read
    if (before.length === 0 && fs.existsSync(file_path)) return [{ uses: 'Read', input: { file_path } }];
    return [{ uses: 'Write', input: { file_path, content } }];
  },
  ask({ words, answers: [answer] }) {
    if (answer) {
      const [, chosen] = /="([^"]*)"/.exec(answer.text) ?? [];
      return chosen ? [{ says: `You chose ${chosen}.` }] : [];
    }
    const { question, options } = questionIn(words);
    const choices = options.map((label) => ({ label, description: `Take ${label}` }));
    return [{ uses: 'AskUserQuestion', input: { questions: [{ question, header: 'A choice', multiSelect: false, options: choices }] } }];
  },
  plan({ words, before, answers }) {
    if (before.at(-1)?.tool === 'ExitPlanMode') return answers.at(-1)?.failed ? [{ ends: true }] : [];
    // It says where a plan is to be written down, and shows the user what stands there
    const [file_path] = /\/[^\s"\\]+\/plans\/[\w-]+\.md/.exec(sent) ?? [];
    if (file_path && before.length === 0) return [{ uses: 'Write', input: { file_path, content: words } }];
    return [{ uses: 'ExitPlanMode', input: { plan: words } }];
  },
  // An agent whose last answer is empty is asked once more, so this one has something to say at the end
  delegate: once((words) => {
    const input = { description: 'A step', prompt: `${words} then say it is done`, subagent_type: 'general-purpose' };
    return [{ uses: 'Agent', input }];
  }),
  use: once((words) => {
    const [tool, ...input] = words.split(' ');
    return [{ uses: tool, input: JSON.parse(input.join(' ') || '{}') as Record<string, unknown> }];
  }),
});
