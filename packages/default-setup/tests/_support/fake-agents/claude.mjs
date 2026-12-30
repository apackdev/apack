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
  isGrave,
  isOld,
  knownOf,
  note,
  oneShotAnswer,
  placeOf,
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
/** The values of a flag that takes several */
const optionsOf = (flag) => {
  const after = has(flag) ? args.slice(args.indexOf(flag) + 1) : [];
  const end = after.findIndex((arg) => arg.startsWith('--'));
  return end < 0 ? after : after.slice(0, end);
};
const print = (text, code = 0) => process.stdout.write(`${text}\n`, () => process.exit(code));
/** The mode in which it asks for as little as it can. It goes into it only where it was started with a word for that */
const BYPASS = 'bypassPermissions';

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
/** What files held before its tools changed them, each a file that the session's names */
const copies = path.join(configDir, 'file-history');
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

/** What the model answers with where it refuses what it is asked, as it is said in the place of an answer */
const refusalOf = (why) => `API Error: 400 ${why}`;

if (has('--version')) print('2.1.0 (Claude Code)');
else if (args[0] === 'auth' && fs.existsSync(path.join(HOME, 'signed-out')))
  print(JSON.stringify({ loggedIn: false, authMethod: 'none' }), 1);
else if (args[0] === 'auth') print(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'user@example.com' }));
else if (has('--rewind-files')) rewindFiles(option('--resume'), option('--rewind-files'));
else if (option('-p') === '/context') print(CONTEXT_REPORT);
else if (has('-p')) await answerOnce();
else if (['doctor', 'mcp', 'agents'].includes(args[0])) print(`The fake Claude Code was asked for: ${args.join(' ')}`);
else if (has('--print')) converse();
else print(`The fake Claude Code does not answer ${args.join(' ')}`, 2);

async function answerOnce() {
  // Where an error belongs it complains of other things, and answers all the same
  process.stderr.write(`[claude-code:unrecognized_model] ${JSON.stringify({ model: 'fake-claude', query_source: 'sdk' })}\n`);
  const { refuses, says } = await oneShotAnswer();
  if (refuses === undefined) print(says);
  else print(refusalOf(refuses), 1);
}

/** Puts back what the session's tools had changed since the user's message `uuid`, where it still has the copies */
function rewindFiles(id, uuid) {
  const refuse = (why) => process.stderr.write(`${why}\n`, () => process.exit(1));
  const lines = readSession(id);
  if (!lines) return refuse(`No conversation found with session ID: ${id}`);
  const from = lines.findIndex((line) => line.uuid === uuid);
  if (from < 0) return refuse(`Error: --rewind-files requires a user message UUID, but ${uuid} is not a user message in this session`);
  const changes = lines.slice(from).filter((line) => line.type === 'file-history');
  if (changes.some(({ copy }) => copy && !fs.existsSync(path.join(copies, copy)))) {
    const why = '1 file failed (backup missing, or the file could not be updated)';
    return refuse(`Error: Failed to rewind: No files were restored: ${why}`);
  }
  for (const { file, copy } of changes.reverse()) {
    if (copy) fs.copyFileSync(path.join(copies, copy), file);
    else fs.rmSync(file, { force: true });
  }
  print(`Files rewound to state at message ${uuid}`);
}

// ─── A conversation ──────────────────────────────────────────────────────────

/** An error the turn ends with, which the CLI says on its result line */
class TurnFailed extends Error {}

function converse() {
  let mode = option('--permission-mode') ?? 'default';
  const mayBypass = mode === BYPASS || has('--allow-dangerously-skip-permissions');
  if (mayBypass && fs.existsSync(path.join(HOME, 'no-bypass'))) {
    process.stderr.write('--dangerously-skip-permissions cannot be used with root/sudo privileges for security reasons\n');
    process.exit(1);
  }
  const goInto = (wanted) => {
    if (wanted !== BYPASS || mayBypass) mode = wanted;
  };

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
        const { subtype, mode: wanted } = message.request;
        const respond = (response) => emit({ type: 'control_response', response: { request_id: message.request_id, ...response } });
        if (subtype !== 'set_permission_mode') respond({ subtype: 'success', response: {} });
        else if (isOld()) respond({ subtype: 'error', error: `Unsupported control request subtype: ${subtype}` });
        else {
          goInto(wanted);
          respond({ subtype: 'success', response: { mode } });
        }
        if (subtype === 'interrupt') stop.abort();
      } else if (message.type === 'control_response') {
        asked.get(message.response.request_id)?.(message.response.response);
        asked.delete(message.response.request_id);
      } else if (message.type === 'user') {
        turns.push(message);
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

  const folders = [process.cwd(), ...optionsOf('--add-dir')];
  /** What it was allowed, by its settings as it was started and with an answer since. A pattern's signs are not escaped here */
  const rules = new Set((JSON.parse(option('--settings') ?? '{}').permissions?.allow ?? []).map((rule) => rule.replace(/\\(.)/g, '$1')));

  /** The rules that allow it to use a tool so. It suggests the last of them */
  function rulesFor(tool, { file_path: file, command, url }) {
    const top = file?.replace(/^([a-z]):/i, (_, drive) => `/${drive.toLowerCase()}`).replaceAll('\\', '/');
    if (tool === 'Read') return [`Read(/${top})`, `Read(/${path.posix.dirname(top)}/**)`];
    if (tool === 'WebFetch') return [`WebFetch(domain:${new URL(url).hostname})`];
    if (tool === 'Bash') return [`Bash(${command.split(' ')[0]}:*)`];
    return [];
  }
  const allow = (update) => {
    if (update.type === 'setMode') goInto(update.mode);
    if (update.type === 'addDirectories') folders.push(...update.directories);
    if (update.type === 'addRules') for (const { toolName, ruleContent } of update.rules) rules.add(`${toolName}(${ruleContent})`);
  };

  /** What has it ask before it uses a tool, by the CLI's own word for that; nothing where it goes ahead */
  function reasonToAsk(tool, input) {
    if (tool === 'AskUserQuestion' || tool === 'ExitPlanMode') return 'other';
    if (tool === 'Bash' && isGrave(input.command)) return 'safetyCheck';
    if (tool === 'Agent' || mode === BYPASS || rulesFor(tool, input).some((rule) => rules.has(rule))) return undefined;
    if (tool !== 'Write' && tool !== 'Read') return 'mode';
    const place = placeOf(input.file_path, folders);
    if (place === 'outside') return 'workingDir';
    if (tool === 'Read') return undefined;
    if (place === 'git') return 'safetyCheck';
    return mode === 'acceptEdits' ? undefined : 'mode';
  }

  /** What it says could be allowed for good with what it asks: to be kept in its settings, but for a mode and a folder */
  function suggestionsFor(tool, input, reason) {
    if (tool === 'Write') {
      const directories = [path.dirname(input.file_path)];
      const folder = { type: 'addDirectories', directories, destination: 'session' };
      return [...(reason === 'workingDir' ? [folder] : []), { type: 'setMode', mode: 'acceptEdits', destination: 'session' }];
    }
    const [, toolName, ruleContent] = /^(\w+)\((.*)\)$/.exec(rulesFor(tool, input).at(-1) ?? '') ?? [];
    return toolName ? [{ type: 'addRules', rules: [{ toolName, ruleContent }], behavior: 'allow', destination: 'localSettings' }] : [];
  }

  async function turn({ message: { content }, client_composed: isComposed }, signal) {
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
    /** Says a line, which the session keeps but for what an agent of its own says and does */
    const tell = (line, by) => {
      if (!by) keep(line);
      emit({ ...line, session_id: id, parent_tool_use_id: by?.tool ?? null });
    };
    const assistant = (block, by) => tell({ type: 'assistant', uuid: randomUUID(), message: { role: 'assistant', content: [block] } }, by);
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
    /** Uses a tool, or has `by`, an agent of its own, use it: asks first where it has to, does it, and gives back what it was answered */
    async function use(tool, input, act, { asks = reasonToAsk(tool, input), takenBack, by } = {}) {
      const toolUseId = `toolu_${randomUUID()}`;
      if (!by) {
        begin();
        stream({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: toolUseId, name: tool, input: {} } });
        stream({ type: 'content_block_stop', index: 0 });
      }
      assistant({ type: 'tool_use', id: toolUseId, name: tool, input }, by);
      if (!by) end();
      const request = {
        subtype: 'can_use_tool',
        tool_name: tool,
        input,
        tool_use_id: toolUseId,
        decision_reason_type: asks,
        permission_suggestions: suggestionsFor(tool, input, asks),
        ...(asks === 'safetyCheck' && { suppress_always_allow_rule: true }),
        ...(by && { agent_id: by.id }),
      };
      const verdict = asks ? await ask(request, takenBack) : { behavior: 'allow', updatedInput: input };
      if (!verdict) return undefined;
      const answered = (output, isError) => {
        const block = { type: 'tool_result', tool_use_id: toolUseId, content: output, ...(isError && { is_error: true }) };
        tell({ type: 'user', uuid: randomUUID(), message: { role: 'user', content: [block] } }, by);
      };
      verdict.updatedPermissions?.forEach(allow);
      if (verdict.behavior !== 'allow') answered(`<tool_use_error>${verdict.message}</tool_use_error>`, true);
      else answered(await act(verdict.updatedInput, toolUseId));
      return verdict;
    }

    /** Does what the steps say. What `by` does, an agent of its own, nobody is told of but by the tools it uses */
    async function act(steps, by) {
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
            await use('Read', { file_path: path.resolve(said) }, () => `1\tthe contents of ${said}`, { by });
            break;
          case 'fetch':
            await Promise.all(
              said.split(' & ').map((url) => use('WebFetch', { url, prompt: 'What does it say?' }, () => `the page at ${url}`, { by })),
            );
            break;
          case 'run':
            await Promise.all(
              said.split(' & ').map((command) => use('Bash', { command, description: 'A command' }, () => `ran ${command}`, { by })),
            );
            break;
          case 'write': {
            const { file, content: written } = fileIn(said, process.cwd());
            const save = () => {
              const before = writeFile({ file, content: written });
              const copy = before === null ? null : randomUUID();
              if (copy) writeFile({ file: path.join(copies, copy), content: before });
              keep({ type: 'file-history', file, copy });
              return `File created successfully at: ${file}`;
            };
            await use('Write', { file_path: file, content: written }, save, { by });
            break;
          }
          case 'delegate':
            await use('Agent', { description: said, prompt: said }, async (_input, tool) => {
              await act(stepsIn(said), { id: randomUUID(), tool });
              return 'It is done';
            });
            break;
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
            await write('text', sightOf(imagesIn(content), isComposed ? [] : mentionedIn(text)));
            break;
          case 'rules':
            await write('text', knownOf(said, option('--append-system-prompt')));
            break;
          case 'again': {
            end();
            const status = said === 'nothing' ? null : Number(said);
            const tries = { attempt: 1, max_retries: 10, retry_delay_ms: 30_000 };
            emit({ type: 'system', subtype: 'api_retry', ...tries, error_status: status, error: 'unknown' });
            break;
          }
          case 'shorten':
            end();
            emit({ type: 'system', subtype: 'status', status: 'compacting' });
            await released('shorten', signal);
            emit({ type: 'system', subtype: 'status', status: null, compact_result: 'success' });
            break;
          case 'mumble':
            emit(null);
            stream();
            await ask();
            break;
          case 'fail':
            throw new TurnFailed(refusalOf(said));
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
      result({ subtype: 'success', is_error: true, result: error.message, api_error_status: 400, terminal_reason: 'api_error' });
    }
  }
}

/** The files that a message names after an `@`, as far as there are such: what is in them goes in their place */
const mentionedIn = (text) => [...text.matchAll(/(?:^|\s)@(\S+)/g)].map(([, file]) => file).filter((file) => fs.existsSync(file));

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
