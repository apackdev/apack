#!/usr/bin/env node
// Stands in for the Claude Code CLI: its arguments, its lines on the standard streams and its session files, acting
// out the script in the message it is sent (`script.mjs`). It runs nothing but git, for a worktree, and reaches no network.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  emit,
  fileIn,
  HOME,
  note,
  oneShotAnswer,
  questionIn,
  readLines,
  released,
  scriptIn,
  sightOf,
  stepsIn,
  wordsOf,
  writeFile,
} from './script.mjs';

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const option = (flag) => (has(flag) ? args[args.indexOf(flag) + 1] : undefined);
const print = (text, code = 0) => process.stdout.write(`${text}\n`, () => process.exit(code));

note({ agent: 'claude-code', args, cwd: process.cwd(), env: { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR } });

// The git worktree it makes for itself, and goes on in; a folder will do where it is started in no repository
if (has('--worktree')) {
  const worktree = path.join(process.cwd(), '.claude', 'worktrees', 'its-own');
  if (fs.existsSync('.git')) execFileSync('git', ['worktree', 'add', '--quiet', '-b', 'its-own', worktree]);
  else fs.mkdirSync(worktree, { recursive: true });
  process.chdir(worktree);
}

// ─── Sessions, one file of lines each, where the CLI keeps them ──────────────

const configDir = process.env.CLAUDE_CONFIG_DIR;
if (!configDir) throw new Error('The fake Claude Code keeps its sessions in CLAUDE_CONFIG_DIR, which is not set');
const bucket = path.join(configDir, 'projects', process.cwd().replace(/[^a-zA-Z0-9]/g, '-'));
const fileOf = (id) => path.join(bucket, `${id}.jsonl`);
const readSession = (id) =>
  fs.existsSync(fileOf(id))
    ? fs
        .readFileSync(fileOf(id), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : undefined;

/** How full it says a session is */
const CONTEXT_REPORT = `## Context Usage

**Model:** fake-claude
**Tokens:** 12k / 200k (6%)

### Estimated usage by category

| Category | Tokens | Percentage |
|---|---|---|
| Messages | 12k | 6.0% |
| Free space | 188k | 94.0% |
`;

if (has('--version')) print('2.1.0 (Claude Code)');
else if (args[0] === 'auth' && fs.existsSync(path.join(HOME, 'signed-out')))
  print(JSON.stringify({ loggedIn: false, authMethod: 'none' }), 1);
else if (args[0] === 'auth') print(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'user@example.com' }));
else if (has('--rewind-files')) rewindFiles(option('--resume'), option('--rewind-files'));
else if (option('-p') === '/context') print(CONTEXT_REPORT);
else if (has('-p')) print(await oneShotAnswer());
else if (['doctor', 'mcp', 'agents'].includes(args[0])) print(`The fake Claude Code was asked for: ${args.join(' ')}`);
else if (has('--print')) converse();
else print(`The fake Claude Code does not answer ${args.join(' ')}`, 2);

/** Puts back what the session's tools had changed since the user's message `uuid` */
function rewindFiles(id, uuid) {
  const lines = readSession(id);
  if (!lines) return process.exit(0);
  const from = lines.findIndex((line) => line.uuid === uuid);
  if (from < 0) {
    process.stderr.write(`Error: No file history for message ${uuid}\n`);
    return process.exit(1);
  }
  for (const { file, before } of lines
    .slice(from)
    .filter((line) => line.type === 'file-history')
    .reverse()) {
    if (before === null) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, before);
  }
  print(`Files rewound to state at message ${uuid}`);
}

// ─── A conversation ──────────────────────────────────────────────────────────

/** An error the turn ends with, which the CLI says on its result line */
class TurnFailed extends Error {}

function converse() {
  const resumed = option('--resume');
  let lines = [];
  let refusal;
  if (resumed) {
    const kept = readSession(resumed);
    if (!kept) refusal = `No conversation found with session ID: ${resumed}`;
    lines = kept ?? [];
    const at = option('--resume-session-at');
    if (at && kept) {
      const index = lines.findIndex((line) => line.uuid === at);
      if (index < 0) refusal = `No message found with message.uuid of: ${at}`;
      lines = lines.slice(0, index + 1);
    }
  }
  const goesOn = resumed && !has('--fork-session');
  const id = goesOn ? resumed : randomUUID();

  const keep = (line) => {
    lines.push({ sessionId: id, cwd: process.cwd(), timestamp: new Date().toISOString(), ...line });
    if (has('--no-session-persistence')) return;
    fs.mkdirSync(bucket, { recursive: true });
    fs.writeFileSync(fileOf(id), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  };

  /** What the app was asked and has not answered, by the request's id */
  const asked = new Map();
  let stop = new AbortController();
  let over = false;
  const turns = [];

  readLines(
    (message) => {
      if (message.type === 'control_request') {
        emit({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response: {} } });
        if (message.request.subtype === 'interrupt') stop.abort();
      } else if (message.type === 'control_response') {
        asked.get(message.response.request_id)?.(message.response.response);
        asked.delete(message.response.request_id);
      } else if (message.type === 'user') {
        turns.push(message.message.content);
        if (turns.length === 1) void takeTurns();
      }
    },
    () => {
      over = true;
      // Closed with a turn going on is the app gone, and nobody to say anything to
      process.exit(turns.length === 0 ? 0 : 1);
    },
  );
  process.on('SIGTERM', () => process.exit(143));

  async function takeTurns() {
    while (turns.length > 0 && !over) {
      stop = new AbortController();
      await turn(turns[0], stop.signal);
      turns.shift();
    }
  }

  /** Asks the app for something, such as whether a tool may be used, and gives its answer; none where it gave none, the
   *  turn is stopped or `takenBack` aborts */
  function ask(request, takenBack) {
    const requestId = randomUUID();
    emit({ type: 'control_request', request_id: requestId, request });
    return new Promise((resolve) => {
      asked.set(requestId, resolve);
      AbortSignal.any([stop.signal, ...(takenBack ? [takenBack] : [])]).addEventListener('abort', () => {
        emit({ type: 'control_cancel_request', request_id: requestId });
        resolve(undefined);
      });
    });
  }

  const mode = option('--permission-mode') ?? 'default';
  const allowed = new Set(args.slice(args.indexOf('--allowed-tools') + 1));
  const mayUse = (tool) =>
    allowed.has(tool) || mode === 'bypassPermissions' || (mode === 'acceptEdits' && (tool === 'Write' || tool === 'Edit'));

  async function turn(content, signal) {
    const started = Date.now();
    const text =
      typeof content === 'string'
        ? content
        : content
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('\n');
    emit({
      type: 'system',
      subtype: 'init',
      session_id: id,
      cwd: process.cwd(),
      model: option('--model') ?? 'fake-claude',
      permissionMode: mode,
      tools: [],
    });
    /** How many words it wrote, and thought before: both are what its result calls its output */
    let words = 0;
    let answer = '';
    /** The assistant message being written, which a tool's answer ends */
    let writing = false;

    const result = (outcome) => {
      const usage = { input_tokens: 100, cache_creation_input_tokens: 5, cache_read_input_tokens: 20, output_tokens: words };
      emit({ type: 'result', session_id: id, duration_ms: Date.now() - started, num_turns: 1, total_cost_usd: 0.01, usage, ...outcome });
    };
    if (refusal) {
      result({ subtype: 'error_during_execution', is_error: true, total_cost_usd: 0, errors: [refusal] });
      return;
    }
    if (text.trim() === '/context') {
      result({ subtype: 'success', result: CONTEXT_REPORT, total_cost_usd: 0 });
      return;
    }
    if (text.startsWith('/compact')) {
      const kept = lines.filter((line) => line.type === 'user').length;
      lines = [];
      keep({
        type: 'user',
        uuid: randomUUID(),
        isCompactSummary: true,
        message: { role: 'user', content: `A summary of ${kept} messages` },
      });
      emit({ type: 'system', subtype: 'compact_boundary', session_id: id });
      result({ subtype: 'success', result: `Compacted ${kept} messages` });
      return;
    }

    const userUuid = randomUUID();
    keep({ type: 'user', uuid: userUuid, message: { role: 'user', content } });
    if (has('--replay-user-messages')) emit({ type: 'user', uuid: userUuid, session_id: id, message: { role: 'user', content } });

    const stream = (event) => has('--include-partial-messages') && emit({ type: 'stream_event', session_id: id, event });
    const begin = () => {
      if (!writing) stream({ type: 'message_start', message: { id: randomUUID(), role: 'assistant', content: [] } });
      writing = true;
    };
    const end = () => {
      if (writing) stream({ type: 'message_stop' });
      writing = false;
    };
    const assistant = (block) => {
      const line = { type: 'assistant', uuid: randomUUID(), message: { role: 'assistant', content: [block] } };
      keep(line);
      emit({ ...line, session_id: id });
    };
    async function write(kind, words_) {
      begin();
      stream({ type: 'content_block_start', index: 0, content_block: { type: kind, [kind]: '' } });
      let written = '';
      for await (const word of wordsOf(words_, signal)) {
        written += word;
        stream({ type: 'content_block_delta', index: 0, delta: { type: `${kind}_delta`, [kind]: word } });
      }
      stream({ type: 'content_block_stop', index: 0 });
      if (kind === 'text') answer += written;
      if (!written) return;
      words += written.trim().split(' ').length;
      assistant({ type: kind, [kind]: written });
    }
    /** Uses a tool: asks first unless it may, does it, and gives back what it answered */
    async function use(tool, input, act, { asks = !mayUse(tool), takenBack } = {}) {
      begin();
      const toolUseId = `toolu_${randomUUID()}`;
      stream({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: toolUseId, name: tool, input: {} } });
      stream({ type: 'content_block_stop', index: 0 });
      assistant({ type: 'tool_use', id: toolUseId, name: tool, input });
      end();
      const request = { subtype: 'can_use_tool', tool_name: tool, input, tool_use_id: toolUseId };
      const verdict = asks ? await ask(request, takenBack) : { behavior: 'allow', updatedInput: input };
      if (!verdict) return undefined;
      const answered = (output, isError) => {
        const block = { type: 'tool_result', tool_use_id: toolUseId, content: output, ...(isError && { is_error: true }) };
        const line = { type: 'user', uuid: randomUUID(), message: { role: 'user', content: [block] } };
        keep(line);
        emit({ ...line, session_id: id });
      };
      if (verdict.behavior !== 'allow') answered(`<tool_use_error>${verdict.message}</tool_use_error>`, true);
      else answered(act(verdict.updatedInput));
      return verdict;
    }

    async function act(steps) {
      for (const { verb, words: said } of steps) {
        if (signal.aborted) break;
        switch (verb) {
          case 'say':
            await write('text', said);
            break;
          case 'think':
            await write('thinking', said);
            break;
          case 'read':
            await use('Read', { file_path: path.resolve(said) }, () => `1\tthe contents of ${said}`);
            break;
          case 'run':
            await Promise.all(
              said.split(' & ').map((command) => use('Bash', { command, description: 'A command' }, () => `ran ${command}`)),
            );
            break;
          case 'write': {
            const { file, content: written } = fileIn(said, process.cwd());
            await use('Write', { file_path: file, content: written }, () => {
              keep({ type: 'file-history', file, before: writeFile({ file, content: written }) });
              return `File created successfully at: ${file}`;
            });
            break;
          }
          case 'make': {
            const { file, content: written } = fileIn(said, process.cwd());
            await use(
              'Bash',
              { command: `echo ${written.trim()}`, description: 'A command' },
              () => {
                writeFile({ file, content: written });
                return '';
              },
              { asks: false },
            );
            break;
          }
          case 'ask': {
            const { question } = questionIn(said);
            let chosen;
            await use('AskUserQuestion', questionsOf(said), ({ answers }) => {
              chosen = answers?.[question];
              return `User has answered your questions: ${JSON.stringify(answers)}`;
            });
            if (chosen) await write('text', `You chose ${chosen}.`);
            break;
          }
          case 'wonder': {
            const takenBack = new AbortController();
            void released('wonder', signal).then(() => takenBack.abort());
            await use('AskUserQuestion', questionsOf(said), () => 'User has answered your questions', { takenBack: takenBack.signal });
            break;
          }
          case 'plan': {
            const verdict = await use('ExitPlanMode', { plan: said }, () => 'User has approved your plan. You can now start coding.');
            // What the user wants of the plan instead is done in the place of the rest
            if (verdict?.behavior === 'deny') return act(stepsIn(verdict.message));
            break;
          }
          case 'wait':
            await released(said, signal);
            break;
          case 'recall':
            await write('text', `I was told: ${told(lines).join(' | ')}`);
            break;
          case 'look':
            await write('text', sightOf(imagesIn(content)));
            break;
          case 'rules':
            await write('text', `My rules: ${option('--append-system-prompt') ?? 'none'}`);
            break;
          case 'mumble':
            emit(null);
            stream();
            await ask();
            break;
          case 'fail':
            throw new TurnFailed(said);
          case 'die':
            process.stderr.write('fake-claude: gone\n');
            process.exit(3);
        }
      }
    }

    try {
      await act(stepsIn(text));
      end();
      if (signal.aborted) result({ subtype: 'error_during_execution', is_error: true, errors: ['Request was aborted.'] });
      else result({ subtype: 'success', is_error: false, result: answer });
    } catch (error) {
      if (!(error instanceof TurnFailed)) throw error;
      end();
      result({ subtype: 'error_during_execution', is_error: true, errors: [error.message] });
    }
  }
}

const imagesIn = (content) =>
  typeof content === 'string'
    ? []
    : content.filter((b) => b.type === 'image').map(({ source }) => ({ mimeType: source.media_type, data: source.data }));

/** What its question tool is called with, to ask what a step says */
function questionsOf(words) {
  const { question, options } = questionIn(words);
  const choices = options.map((label) => ({ label, description: `Take ${label}` }));
  return { questions: [{ question, header: 'A choice', multiSelect: false, options: choices }] };
}

/** The messages of the user's a session holds, a tool's answers aside */
function told(lines) {
  return lines
    .filter((line) => line.type === 'user')
    .map((line) => line.message.content)
    .map((content) =>
      typeof content === 'string'
        ? content
        : content
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('\n'),
    )
    .filter(Boolean)
    .map((text) => scriptIn(text) ?? text.trim().split('\n').at(-1));
}
