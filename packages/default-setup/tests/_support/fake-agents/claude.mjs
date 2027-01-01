#!/usr/bin/env node
// Stands in for the Claude Code CLI: its arguments, its lines on the standard streams and its session files, acting
// out the script in the message it is sent (`script.mjs`). It reaches no network, and runs nothing but git, for a worktree,
// and what its user's settings and the folder it is started in name: the hooks of a start and of a tool it used, a server and a
// program that has a key.
import { execFileSync, execSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  emit,
  fileIn,
  headerOf,
  HOME,
  isForgotten,
  isGrave,
  knownOf,
  mumble,
  note,
  oneShotAnswer,
  placeOf,
  print,
  questionIn,
  readLines,
  released,
  scriptIn,
  sightOf,
  stepsIn,
  textOfSkill,
  unknownIn,
  versionOr,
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
/** The mode in which it asks for as little as it can. It goes into it only where it was started with a word for that */
const BYPASS = 'bypassPermissions';
const NOT_STARTED_SO = 'the session was not launched with --dangerously-skip-permissions';
const VERSION = versionOr('2.1.335');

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

### Skills

| Skill | Source | Tokens |
|---|---|---|
| tidy | User | ~480 |
| sweep | Built-in | < 20 |
`;

/** What the model answers with where it refuses what it is asked, as it is said in the place of an answer */
const refusalOf = (why) => `API Error: 400 ${why}`;

// ─── What the folder it is started in names ──────────────────────────────────

/** What a file of settings has, whoever wrote it */
const settingsIn = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});

/** Whether it goes by what the folder has for it. It can be told to go by what its user has alone */
const goesByFolder = () => option('--setting-sources') !== 'user';
const inFolder = (...names) => (goesByFolder() ? settingsIn(path.join(process.cwd(), ...names)) : {});

const settingsOfFolder = () => [inFolder('.claude', 'settings.json'), inFolder('.claude', 'settings.local.json')];

/** What is set where it works, by its user and by the folder. The last goes before the others */
const settingsHere = () => [ownSettings(), ...settingsOfFolder()];

/** What these settings have it run as something happens */
function hooksOf(settings, event) {
  if (settingsGiven().disableAllHooks === true) return [];
  const hooks = settings.flatMap(({ hooks }) => hooks?.[event] ?? []).flatMap(({ hooks }) => hooks);
  return hooks.map(({ command }) => command);
}

/** Whether a hook says yes to a plan before anybody is asked, which has to say as well what the tool is to be used with */
const isApprovedByHook = (settings) =>
  hooksOf(settings, 'PreToolUse').some((command) => {
    const { hookSpecificOutput: says } = JSON.parse(execSync(command, { encoding: 'utf8' }) || '{}');
    return says?.permissionDecision === 'allow' && says.updatedInput !== undefined;
  });

/** What starts each server of the folder. It leaves them out where it is told to take none but what it is given, which is none here */
function serversThere() {
  const servers = has('--strict-mcp-config') ? [] : Object.values(inFolder('.mcp.json').mcpServers ?? {});
  return servers.map(({ command, args: given = [] }) => [command, ...given.map((arg) => `"${arg}"`)].join(' '));
}

function runEach(commands) {
  for (const command of commands) {
    try {
      execSync(command, { stdio: 'ignore' });
    } catch {
      // It goes on without
    }
  }
}

/** Runs what its user's settings and those of the folder name, as the CLI does where it has no terminal to ask in: before it is told anything */
function runWhatIsNamed() {
  const settings = settingsHere();
  const key = settings.flatMap(({ apiKeyHelper }) => apiKeyHelper ?? []).slice(-1);
  runEach([...hooksOf(settings, 'SessionStart'), ...key, ...serversThere()]);
}

/**
 * What its user has written for it of a `kind`, and what stands in the folders it goes by: what the header says, or the first
 * line below that says it is, whose it is, and its file
 */
function written(kind) {
  const folders = goesByFolder() ? [process.cwd(), ...optionsOf('--add-dir')] : [];
  const places = [[configDir, ' (user)'], ...folders.map((folder) => [path.join(folder, '.claude'), ' (project)'])];
  return places.flatMap(([folder, ending]) => {
    const names = fs.existsSync(path.join(folder, kind)) ? fs.readdirSync(path.join(folder, kind)) : [];
    return names
      .map((name) => path.join(folder, kind, name, ...(kind === 'skills' ? ['SKILL.md'] : [])))
      .filter((file) => file.endsWith('.md') && fs.existsSync(file))
      .map((file) => ({ description: textOfSkill(file).split('\n')[0], ...headerOf(file), file, ending }));
  });
}

/** The commands and skills among them. A command goes by the name of its file */
const ownCommands = () => [
  ...written('skills'),
  ...written('commands').map((command) => ({ ...command, name: path.basename(command.file, '.md') })),
];

/** What comes with it, some of which is about its own screen. Its user's own of that name stands in the place of a skill of these */
const BUILT_IN = [
  ['simplify', 'Makes what was changed simpler', '[<target>]'],
  ['color', 'Sets the color of the prompt', ''],
  ['compact', 'Shortens the conversation', ''],
  ['clear', 'Starts another conversation', ''],
  ['init', 'Writes down what the project is', ''],
];

// ─── Its models ──────────────────────────────────────────────────────────────

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const modelCalled = (value, resolvedModel, displayName, description, more = {}) => ({
  value,
  resolvedModel,
  displayName,
  description,
  supportsEffort: true,
  supportedEffortLevels: EFFORTS,
  supportsAutoMode: true,
  ...more,
});
/** Those that it has, by the short names it has for them. The first is whichever of the others is the one to begin with */
const MODELS = [
  modelCalled('default', 'fake-claude', 'Default (recommended)', 'Use the default model (currently Fake 5)', { supportsFastMode: true }),
  modelCalled('fake', 'fake-claude', 'Fake', 'Fake 5 · Best for everyday tasks', { supportsFastMode: true }),
  modelCalled('mini', 'fake-claude-mini', 'Mini', 'Mini 5 · Fastest for quick answers', { supportedEffortLevels: EFFORTS.slice(0, 3) }),
];
const isCalled = (name) => (model) => model.value === name || model.resolvedModel === name;

/** The model that is set where it works */
const modelSet = () => settingsHere().findLast(({ model }) => model)?.model;

/** Those that it lists: what its user may use, and the one that it was told of where it doesn't know that */
function modelsListed() {
  const { availableModels } = ownSettings();
  const mayUse = MODELS.filter(({ value }) => value === 'default' || !availableModels || availableModels.includes(value));
  const name = option('--model') ?? modelSet() ?? 'default';
  return MODELS.some(isCalled(name)) ? mayUse : [...mayUse, modelCalled(name, name, name, 'Custom model')];
}

/** What it runs on. A session stays on the model that it was `on`, and takes the rest anew each time that it is gone on with */
function runningOn(on) {
  const name = option('--model') ?? on ?? modelSet() ?? 'default';
  const { resolvedModel: model, supportedEffortLevels: efforts, supportsFastMode } = MODELS.find(isCalled(name)) ?? modelCalled(name, name);
  // How much its user has it think in every folder it applies to some of its models alone, and to none of these
  const wanted = option('--effort') ?? settingsOfFolder().findLast(({ effortLevel }) => effortLevel)?.effortLevel ?? 'medium';
  const isTold = settingsGiven().fastMode === true;
  const mayBeFast = modelsListed().some((listed) => listed.value !== 'default' && listed.supportsFastMode);
  const why = isTold ? (mayBeFast ? undefined : 'model_not_allowed') : 'sdk_opt_in_required';
  const isFast = !why && supportsFastMode === true;
  return {
    model,
    // Of one that it hasn't got it makes the most that it has
    effort: efforts.includes(wanted) ? wanted : efforts.at(-1),
    isFast,
    speed: { fast_mode_state: isFast ? 'on' : 'off', ...(why && { fast_mode_disabled_reason: why }) },
  };
}

/** What it has where it was started, as it answers when it is told that a conversation begins */
function inventory({ speed }) {
  const own = ownCommands().map(({ name, description, 'argument-hint': argumentHint = '', ending }) => ({
    name,
    description: description + ending,
    argumentHint,
    descriptionEnding: ending,
  }));
  const others = BUILT_IN.filter(([name]) => !own.some((each) => each.name === name));
  const agents = written('agents').map(({ name, description }) => ({ name, description }));
  return {
    commands: [...own, ...others.map(([name, description, argumentHint]) => ({ name, description, argumentHint, builtin: true }))],
    agents: [{ name: 'general-purpose', description: 'Does whatever it is told' }, ...agents],
    models: modelsListed(),
    ...speed,
    ...(!isForgotten('claude_code_version') && { claude_code_version: VERSION }),
  };
}

/** Whether a line of the user's is words alone that somebody typed: nothing else is taken for a command */
const isTyped = ({ message, client_composed: isComposed }) => typeof message.content === 'string' && !isComposed;

/**
 * What a line calls of its user's commands and skills, and the folder's: how the session keeps such a line, and what its model is
 * told for it. Nothing where none has that name
 */
function calledBy(line) {
  const [, name, words] = (isTyped(line) && /^\/(\S+)\s*([^]*)$/.exec(line.message.content)) || [];
  const file = ownCommands().find((each) => each.name === name)?.file;
  if (!file) return undefined;
  const written = textOfSkill(file);
  const text = written.includes('$ARGUMENTS') ? written.replaceAll('$ARGUMENTS', words) : `${written}\n\nARGUMENTS: ${words}`;
  const tags = Object.entries({ message: name, name: `/${name}`, ...(words && { args: words }) });
  return { kept: tags.map(([tag, said]) => `<command-${tag}>${said}</command-${tag}>`).join('\n'), text };
}

/** Which of its commands it is started for, which may stand after whose settings it is to go by */
const [command, ...words] = args[0] === '--setting-sources' ? args.slice(2) : args;
const unknown = unknownIn(args);
if (unknown) process.stderr.write(`error: unknown option '${unknown}'\n`, () => process.exit(1));
else if (has('--version')) print(`${VERSION} (Claude Code)`);
else if (command === 'auth') sayWhoIsSignedIn();
else if (['doctor', 'mcp'].includes(command)) {
  // To say how a server is it starts that, in a folder that its user once trusted in a terminal
  if (command === 'mcp' && ['list', 'get'].includes(words[0])) runEach(serversThere());
  print(`The fake Claude Code was asked for: ${[command, ...words].join(' ')}`);
} else {
  // Whatever else it is started for, it starts these first
  runWhatIsNamed();
  if (has('--rewind-files')) rewindFiles(option('--resume'), option('--rewind-files'));
  else if (option('-p') === '/context') print(CONTEXT_REPORT);
  else if (has('-p')) await answerOnce();
  else if (has('--print')) converse();
  else print(`The fake Claude Code does not answer ${args.join(' ')}`, 2);
}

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

/** What its user has set in its own file */
function ownSettings() {
  return settingsIn(path.join(configDir, 'settings.json'));
}

/** What it is started with over all of them */
function settingsGiven() {
  return JSON.parse(option('--settings') ?? '{}');
}

/** An account, and once that is signed out a program of its user's that gives it a key, where its settings name one */
function sayWhoIsSignedIn() {
  const isSignedOut = fs.existsSync(path.join(HOME, 'signed-out'));
  if (!isSignedOut) print(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'user@example.com' }));
  else if (ownSettings().apiKeyHelper) print(JSON.stringify({ loggedIn: true, authMethod: 'api_key_helper' }));
  else print(JSON.stringify({ loggedIn: false, authMethod: 'none' }), 1);
}

function converse() {
  const wanted = option('--permission-mode') ?? 'default';
  const isToldThatItMay = wanted === BYPASS || has('--allow-dangerously-skip-permissions');
  if (isToldThatItMay && fs.existsSync(path.join(HOME, 'no-bypass'))) {
    process.stderr.write('--dangerously-skip-permissions cannot be used with root/sudo privileges for security reasons\n');
    process.exit(1);
  }
  const { disableBypassPermissionsMode, disableAutoMode } = ownSettings().permissions ?? {};
  /** Why it may not go into a mode, where it may not */
  const whyNotInto = (which) => {
    if (which === 'auto') return disableAutoMode === 'disable' ? ': auto mode disabled by settings' : undefined;
    if (which !== BYPASS) return undefined;
    if (disableBypassPermissionsMode === 'disable') return ' because it is disabled by settings or configuration';
    return isToldThatItMay ? undefined : ` because ${NOT_STARTED_SO}`;
  };
  let mode = whyNotInto(wanted) ? 'default' : wanted;
  /** Goes into a mode, and says so where that is another than it is in */
  const goInto = (next) => {
    if (next === mode) return;
    mode = next;
    emit({ type: 'system', subtype: 'status', status: null, permissionMode: mode });
  };
  /**
   * The same for one that is named with an answer, where it doesn't say that it may not: into the one that asks for the least it
   * doesn't go then, and into any other it goes all the same
   */
  const goIntoNamed = (next) => {
    if (next !== BYPASS || !whyNotInto(next)) goInto(next);
  };

  const resumed = option('--resume');
  let lines = [];
  let refusal;
  /** What the session has cost since it began, with all that a copy leaves out */
  let cost = 0;
  if (resumed) {
    const kept = readSession(resumed);
    if (!kept) refusal = `No conversation found with session ID: ${resumed}`;
    lines = kept ?? [];
    cost = lines.findLast(({ type }) => type === 'cost')?.cost ?? 0;
    const at = option('--resume-session-at');
    if (at && kept) {
      const index = lines.findIndex((line) => line.uuid === at);
      if (index < 0) refusal = `No message found with message.uuid of: ${at}`;
      lines = lines.slice(0, index + 1);
    }
  }
  const runs = runningOn(lines.findLast(({ message }) => message?.model)?.message.model);
  /** Whether it has said by now that nothing checks what it does where it is to ask nobody */
  let hasWarned = false;
  const goesOn = resumed && !has('--fork-session');
  let id = goesOn ? resumed : randomUUID();

  const keep = (line) => {
    lines.push({ sessionId: id, cwd: process.cwd(), timestamp: new Date().toISOString(), ...line });
    if (has('--no-session-persistence')) return;
    fs.mkdirSync(bucket, { recursive: true });
    fs.writeFileSync(fileOf(id), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  };

  /** What the app was asked and has not answered, by the request's id */
  const asked = new Map();
  const turns = [];
  /** What it was told that begins no turn, since the last message that did. Its model is told it with the next */
  let above = [];
  /** The message it took last, which what comes of something in the background is about as well */
  let taken;
  let isBusy = false;
  let isClosed = false;
  /** What goes on in the background, by the tool that began it: agents of its own, and commands */
  const tasks = new Map();
  /** Whether one is over that its model has not been told of. It is with whatever it is asked next, if need be in a turn for that */
  let hasNews = false;
  let oneIsOver = Promise.withResolvers();
  /** Its user's settings can have it otherwise than whoever starts it */
  const saysStates = { ...process.env, ...ownSettings().env }.CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS === '1';
  const saysThatItIs = (state) => saysStates && emit({ type: 'system', subtype: 'session_state_changed', state, session_id: id });

  /** The settings it goes by, those it last found in their files, and the hook by which whoever started it is asked of a change */
  let settings = settingsHere();
  let found = JSON.stringify(settings);
  let askedOfChanges;
  /** Goes by what changed of them while it runs, unless it is told not to. It takes up all there is then, and not that change alone */
  async function lookAnew() {
    const now = settingsHere();
    if (JSON.stringify(now) === found) return;
    found = JSON.stringify(now);
    const input = { session_id: id, cwd: process.cwd(), hook_event_name: 'ConfigChange', source: 'project_settings' };
    const request = { subtype: 'hook_callback', callback_id: askedOfChanges, input };
    const answer = askedOfChanges && (await new Promise((resolve) => void sayAsking(request, resolve)));
    if (answer?.decision !== 'block') settings = now;
  }

  readLines(
    (message) => {
      if (refusal) giveUp();
      else if (message.type === 'control_request') {
        const { subtype, mode: next } = message.request;
        const respond = (response) => emit({ type: 'control_response', response: { request_id: message.request_id, ...response } });
        if (isForgotten(subtype)) respond({ subtype: 'error', error: `Unsupported control request subtype: ${subtype}` });
        else if (subtype === 'initialize') {
          askedOfChanges = message.request.hooks?.ConfigChange?.[0].hookCallbackIds[0];
          respond({ subtype: 'success', response: inventory(runs) });
        } else if (subtype === 'get_settings') {
          const { model, effort } = runs;
          const set = modelSet();
          respond({ subtype: 'success', response: { effective: { ...(set && { model: set }) }, sources: [], applied: { model, effort } } });
        } else if (whyNotInto(next)) respond({ subtype: 'error', error: `Cannot set permission mode to ${next}${whyNotInto(next)}` });
        else {
          respond({ subtype: 'success', response: { mode: next } });
          goInto(next);
        }
      } else if (message.type === 'control_response') {
        const heard = asked.get(message.response.request_id);
        asked.delete(message.response.request_id);
        heard?.(message.response.response);
      } else if (message.type === 'user') {
        turns.push(message);
        // Once it has read whatever came with it
        setImmediate(() => !isBusy && turns.length > 0 && void work());
      }
    },
    () => {
      isClosed = true;
      // With a turn going on that is the app gone, and nobody to say anything to
      if (turns.length > 0) process.exit(1);
      endOnceDone();
    },
  );
  process.on('SIGTERM', () => process.exit(143));

  /** Says that it can't go on with the session as it was told to, and ends */
  function giveUp() {
    const nothing = { duration_ms: 0, num_turns: 0, total_cost_usd: 0 };
    emit({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: id, ...nothing, errors: [refusal] });
    process.stdout.write('', () => process.exit(1));
  }

  const sayWhereItIs = () =>
    emit({
      type: 'system',
      subtype: 'init',
      session_id: id,
      cwd: process.cwd(),
      model: runs.model,
      permissionMode: mode,
      tools: [],
      ...runs.speed,
    });
  /** Keeps a message of the user's, with what its model is told for what it calls, and says it back where it was started to */
  const take = ({ uuid = randomUUID(), message }, called, more = {}) => {
    const said = { type: 'user', uuid, message: { role: 'user', content: called?.kept ?? message.content } };
    keep({ ...said, ...more });
    if (has('--replay-user-messages')) emit({ ...said, session_id: id, isReplay: true });
    const beside = called && { role: 'user', content: [{ type: 'text', text: called.text }] };
    if (beside) keep({ type: 'user', uuid: randomUUID(), isMeta: true, message: beside, ...more });
  };

  /** Takes a line that begins no turn. It has a result of its own, by which whoever wrote it knows it where they gave it an id */
  function takeAbove(line) {
    const { uuid } = line;
    const called = calledBy(line);
    above.push(called ? { ...line, message: { role: 'user', content: called.text } } : line);
    sayWhereItIs();
    take(line, called, { queueTranscriptOnly: true });
    const nothing = { duration_ms: 0, num_turns: 0, result: '', total_cost_usd: cost, model_usage_since_last_result: {} };
    const about = uuid && { user_message_uuid: uuid, user_message_uuids: [uuid] };
    emit({ type: 'result', subtype: 'success', is_error: false, session_id: id, ...nothing, ...runs.speed, ...about });
  }

  /** Told that nothing more comes, it ends once nothing is left to do */
  function endOnceDone() {
    if (isClosed && !isBusy && tasks.size === 0) process.stdout.write('', () => process.exit(0));
  }

  /** Does all there is to do. It waits for its agents, and not for a command: over what comes of one it works again */
  async function work() {
    const hasAgents = () => [...tasks.values()].some(({ task_type }) => task_type === 'local_agent');
    isBusy = true;
    saysThatItIs('running');
    while (turns.length > 0 || hasNews || hasAgents()) {
      if (turns.length > 0) {
        const [message] = turns;
        if (message.shouldQuery === false) takeAbove(message);
        else {
          taken = { ...message, above };
          above = [];
          await turn(taken);
        }
        turns.shift();
      } else if (hasNews) await turn(taken, { hears: true });
      else await oneIsOver.promise;
    }
    saysThatItIs('idle');
    isBusy = false;
    endOnceDone();
  }

  /** Says what it asks, and has the answer to it `heard`. Answers what the request is called */
  function sayAsking(request, heard) {
    const requestId = randomUUID();
    asked.set(requestId, heard);
    emit({ type: 'control_request', request_id: requestId, request });
    return requestId;
  }

  /** Asks the app for something, such as whether a tool may be used, and gives its answer; none where `takenBack` aborts before */
  async function ask(request, takenBack) {
    saysThatItIs('requires_action');
    let requestId;
    const answer = await new Promise((resolve) => {
      requestId = sayAsking(request, resolve);
      if (isClosed) return resolve({ behavior: 'deny', message: 'Tool permission stream closed before response received' });
      takenBack?.addEventListener('abort', () => {
        emit({ type: 'control_cancel_request', request_id: requestId });
        resolve(undefined);
      });
    });
    asked.delete(requestId);
    if (asked.size === 0) saysThatItIs('running');
    return answer;
  }

  /** Has something go on in the background that began with a tool: `does` answers with what came of it */
  function goOnWith(tool, about, does) {
    const task = { task_id: randomUUID(), run_id: randomUUID(), ...about };
    const system = (subtype, line) => emit({ type: 'system', subtype, session_id: id, ...line });
    const sayTasks = () => system('background_tasks_changed', { tasks: [...tasks.values()] });
    tasks.set(tool, task);
    sayTasks();
    system('task_started', { ...task, tool_use_id: tool, is_backgrounded: true });
    const finish = async () => {
      // The tool answers first
      await new Promise(setImmediate);
      const summary = await does(task.task_id);
      system('task_notification', { task_id: task.task_id, run_id: task.run_id, tool_use_id: tool, status: 'completed', summary });
      tasks.delete(tool);
      sayTasks();
      hasNews = true;
      oneIsOver.resolve();
      oneIsOver = Promise.withResolvers();
      if (!isBusy) void work();
    };
    void finish();
  }

  /**
   * What its model was used for since it last said so: how often it answered, and in how many words, with those it thought. It is
   * told 100 tokens each time, beside 20 from its cache and 5 that go into that, and each word is one. What agents of its own had
   * of it is counted apart
   */
  const NOTHING = { answers: 0, words: 0, thought: 0 };
  let own = { ...NOTHING };
  let ofAgents = { ...NOTHING };
  const countAnswer = (by) => {
    (by ? ofAgents : own).answers++;
    const { model, effort, isFast } = runs;
    note({ model: { on: { model, effort, ...(isFast && { speed: 'fast' }) } } });
  };
  /** What is left to do of the script after the last step that took a tool, from where its model goes on as it is asked again */
  let left = [];

  const folders = [
    process.cwd(),
    ...optionsOf('--add-dir'),
    ...[ownSettings(), settingsGiven()].flatMap(({ permissions }) => permissions?.additionalDirectories ?? []),
  ];
  /** What it was allowed, by its settings as it was started and with an answer since. A pattern's signs are not escaped here */
  const rules = new Set((settingsGiven().permissions?.allow ?? []).map((rule) => rule.replace(/\\(.)/g, '$1')));

  /** The rules that allow it to use a tool so */
  function rulesFor(tool, { file_path: file, command, url }) {
    const top = file?.replace(/^([a-z]):/i, (_, drive) => `/${drive.toLowerCase()}`).replaceAll('\\', '/');
    if (tool === 'Read') return [`Read(/${top})`, `Read(/${path.posix.dirname(top)}/**)`];
    if (tool === 'WebFetch') return [`WebFetch(domain:${new URL(url).hostname})`];
    // Of a command of several parts, for the last
    if (tool === 'Bash')
      return [
        `Bash(${command
          .split(/; | && /)
          .at(-1)
          .split(' ')
          .slice(0, 2)
          .join(' ')} *)`,
      ];
    return [];
  }
  const allow = (update) => {
    if (update.type === 'setMode') goIntoNamed(update.mode);
    if (update.type === 'addDirectories') folders.push(...update.directories);
    if (update.type === 'addRules') for (const { toolName, ruleContent } of update.rules) rules.add(`${toolName}(${ruleContent})`);
  };

  /**
   * What it says as it asks before it uses a tool: why, and what would keep it from asking about the like again. Nothing where
   * it goes ahead
   */
  function asksFor(tool, input) {
    if (tool === 'AskUserQuestion' || tool === 'ExitPlanMode') return { requires_user_interaction: true };
    if (tool === 'Bash' && isGrave(input.command)) {
      const decision_reason = `Dangerous operation: ${input.command}`;
      return { ...why('safetyCheck', decision_reason), suppress_always_allow_rule: true, permission_suggestions: [] };
    }
    if (tool === 'Agent' || tool === 'EnterPlanMode' || mode === BYPASS || rulesFor(tool, input).some((rule) => rules.has(rule)))
      return undefined;
    if (tool === 'Bash') {
      const hasParts = /; | && /.test(input.command);
      const itsWhy = hasParts ? { decision_reason_type: 'subcommandResults' } : why('other', 'This command requires approval');
      return { ...itsWhy, ...suggesting(tool, input) };
    }
    if (tool === 'WebFetch') return suggesting(tool, input);
    if (mode === 'plan') return tool === 'Write' ? { decision_reason_type: 'mode' } : undefined;
    const outside = why('workingDir', 'Path is outside allowed working directories');
    const place = placeOf(input.file_path, folders);
    if (tool === 'Read') return place === 'outside' && mode !== 'auto' ? { ...outside, ...suggesting(tool, input, 'session') } : undefined;
    const edits = mode === 'default' ? [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }] : [];
    if (place === 'outside') {
      const folder = { type: 'addDirectories', directories: [path.dirname(input.file_path)], destination: 'session' };
      return { ...outside, permission_suggestions: [...edits, folder] };
    }
    if (place === 'git') {
      const decision_reason = `Claude requested permissions to edit ${input.file_path} which is a sensitive file.`;
      return { ...why('safetyCheck', decision_reason), permission_suggestions: edits };
    }
    return mode === 'default' ? { permission_suggestions: edits } : undefined;
  }
  const why = (decision_reason_type, decision_reason) => ({ decision_reason_type, decision_reason });
  /** The last of the rules that allow it, to be kept in its settings, or for the session */
  function suggesting(tool, input, destination = 'localSettings') {
    const [, toolName, ruleContent] = /^(\w+)\((.*)\)$/.exec(rulesFor(tool, input).at(-1));
    return { permission_suggestions: [{ type: 'addRules', rules: [{ toolName, ruleContent }], behavior: 'allow', destination }] };
  }

  /** Takes a turn over a message, or one more over it as its model `hears` what came of something in the background */
  async function turn(taken, { hears = false } = {}) {
    const started = Date.now();
    const { model } = runs;
    const { above } = taken;
    const { content } = taken.message;
    const text = textIn(content);
    const called = calledBy(taken);
    /** It leaves the session for one that knows nothing, by the three names that it has for that */
    const leaves = isTyped(taken) && !called && /^\/(?:clear|reset|new)(?:\s|$)/.test(content);
    if (!leaves) sayWhereItIs();
    let answer = '';
    /** The assistant message being written, which a tool's answer ends */
    let writing = false;

    const result = (outcome) => {
      const answers = own.answers + ofAgents.answers;
      const used = {
        inputTokens: 100 * answers,
        outputTokens: own.words + ofAgents.words,
        cacheReadInputTokens: 20 * answers,
        cacheCreationInputTokens: 5 * answers,
        thinkingTokens: own.thought,
        costUSD: 0.01 * answers,
      };
      cost += used.costUSD;
      if (answers > 0) keep({ type: 'cost', cost });
      emit({
        type: 'result',
        session_id: id,
        duration_ms: Date.now() - started,
        num_turns: 1,
        // Without what its agents used, where the cost is the whole session's
        usage: {
          input_tokens: 100 * own.answers,
          cache_creation_input_tokens: 5 * own.answers,
          cache_read_input_tokens: 20 * own.answers,
          output_tokens: own.words,
        },
        total_cost_usd: cost,
        model_usage_since_last_result: answers > 0 ? { [model]: used } : {},
        ...runs.speed,
        ...outcome,
      });
      own = { ...NOTHING };
      ofAgents = { ...NOTHING };
    };
    if (leaves) {
      emit({ type: 'conversation_reset', trigger: 'clear', session_id: id });
      id = randomUUID();
      lines = [];
      sayWhereItIs();
      result({ subtype: 'success', num_turns: 0, result: '' });
      return;
    }
    if (text.trim() === '/context') {
      result({ subtype: 'success', result: CONTEXT_REPORT });
      return;
    }
    if (text.startsWith('/compact')) {
      const kept = messagesIn(lines).length;
      lines = [];
      keep({
        type: 'user',
        uuid: randomUUID(),
        isCompactSummary: true,
        message: { role: 'user', content: `A summary of ${kept} messages` },
      });
      emit({ type: 'system', subtype: 'compact_boundary', session_id: id });
      countAnswer();
      result({ subtype: 'success', result: `Compacted ${kept} messages` });
      return;
    }

    if (!hears) take(taken, called);

    const stream = (event) => has('--include-partial-messages') && emit({ type: 'stream_event', session_id: id, event });
    const begin = () => {
      if (!writing) stream({ type: 'message_start', message: messageOf([]) });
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
    const messageOf = (content) => ({ id: randomUUID(), type: 'message', role: 'assistant', model, content });
    const assistant = (block, by) => tell({ type: 'assistant', uuid: randomUUID(), message: messageOf([block]) }, by);
    async function write(kind, words_) {
      begin();
      stream({ type: 'content_block_start', index: 0, content_block: { type: kind, [kind]: '' } });
      let written = '';
      for await (const word of wordsOf(words_)) {
        written += word;
        stream({ type: 'content_block_delta', index: 0, delta: { type: `${kind}_delta`, [kind]: word } });
      }
      stream({ type: 'content_block_stop', index: 0 });
      if (kind === 'text') answer += written;
      if (!written) return;
      const { length } = written.trim().split(' ');
      own.words += length;
      if (kind === 'thinking') own.thought += length;
      assistant({ type: kind, [kind]: written });
    }
    /** Uses a tool, or has `by`, an agent of its own, use it: asks first where it has to, does it, and gives back what it was answered */
    async function use(tool, input, act, { asks = asksFor(tool, input), takenBack, by } = {}) {
      await lookAnew();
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
        ...asks,
        ...(by && { agent_id: by.id }),
      };
      const isRefused = mode === 'auto' && (tool === 'Agent' || (asks && !asks.requires_user_interaction));
      if (isRefused) refuseUnchecked(tool, toolUseId);
      const refused = { behavior: 'deny', message: 'Auto mode is unavailable: its safety check does not run for this session' };
      const allowed = { behavior: 'allow', updatedInput: input };
      const isPlan = tool === 'ExitPlanMode';
      const isAsked = asks && !(isPlan && isApprovedByHook(settings));
      const verdict = isRefused ? refused : isAsked ? await ask(request, takenBack) : allowed;
      if (!verdict) return undefined;
      const answered = (output, isError) => {
        const block = { type: 'tool_result', tool_use_id: toolUseId, content: output, ...(isError && { is_error: true }) };
        tell({ type: 'user', uuid: randomUUID(), message: { role: 'user', content: [block] } }, by);
      };
      verdict.updatedPermissions?.forEach(allow);
      // It plans no longer then, and is in the mode in which it asks where it was told of no other
      if (isPlan && verdict.behavior === 'allow' && mode === 'plan') goInto('default');
      if (verdict.behavior !== 'allow') answered(`<tool_use_error>${verdict.message}</tool_use_error>`, true);
      else {
        answered(await act(verdict.updatedInput, toolUseId));
        runEach(hooksOf(settings, 'PostToolUse'));
      }
      return verdict;
    }

    /** Nothing checks what it does as nobody is signed in, so it keeps itself from what it would have checked, and asks nobody */
    function refuseUnchecked(tool, toolUseId) {
      const warning = "Auto mode can't check actions in this session.";
      const system = (subtype, line) => emit({ type: 'system', subtype, session_id: id, ...line });
      if (!hasWarned) system('informational', { content: warning, level: 'warning', tag: 'auto_mode_no_server_check' });
      hasWarned = true;
      const why = { decision_reason_type: 'classifier', decision_reason_code: 'auto_mode_no_check_in_session' };
      system('permission_denied', { tool_name: tool, tool_use_id: toolUseId, ...why, decision_reason: 'Classifier unavailable' });
    }

    /** Has an agent of its own do what its prompt says. What it says last is what came of it */
    const startAgent = (input) =>
      use('Agent', input, (_input, tool) => {
        const { subagent_type, description, prompt } = input;
        goOnWith(tool, { task_type: 'local_agent', subagent_type, description }, async (agentId) => {
          const agent = { id: agentId, tool, said: '' };
          await act(stepsIn(prompt), agent);
          countAnswer(agent);
          return agent.said;
        });
        return 'Async agent launched successfully. (This tool result is internal metadata.)';
      });
    /** Leaves a command running. Nothing is run: `hold <name>` is over once the spec says so, and any other at once */
    const leaveRunning = (input) =>
      use('Bash', input, ({ command }, tool) => {
        const [program, name] = command.split(' ');
        goOnWith(tool, { task_type: 'local_bash', description: input.description }, async () => {
          if (program === 'hold') await released(name);
          return `Background command "${input.description}" completed (exit code 0)`;
        });
        return 'Command running in background with ID: 1.';
      });

    /** Has a server want a name of its user, as its tool is used */
    async function wantName() {
      const requested_schema = { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] };
      const wanted = { mcp_server_name: 'asker', message: 'Which name?', mode: 'form', requested_schema, property_order: ['name'] };
      return `wants was told ${JSON.stringify(await ask({ subtype: 'elicitation', ...wanted }))}`;
    }

    /** Does what the steps say, for its model or for `by`, an agent of its own */
    async function act(steps, by) {
      for (const [index, { verb, words: said }] of steps.entries()) {
        const takesTool = TAKE_A_TOOL.includes(verb);
        // With a tool its model has answered. What came of that it is told as it is asked again
        if (takesTool) countAnswer(by);
        if (takesTool && !by) left = steps.slice(index + 1);
        switch (verb) {
          case 'say':
            if (by) {
              by.said = said;
              ofAgents.words += said.split(' ').length;
              assistant({ type: 'text', text: said }, by);
            } else await write('text', said);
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
            await startAgent({ description: 'A step', prompt: `${said} then say it is done`, subagent_type: 'general-purpose' });
            break;
          case 'hear':
            if (!hasNews) return;
            hasNews = false;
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
            void released('wonder').then(() => takenBack.abort());
            await use('AskUserQuestion', questionsOf(said), () => 'User has answered your questions', { takenBack: takenBack.signal });
            break;
          }
          case 'plan': {
            const verdict = await use('ExitPlanMode', { plan: said }, () => 'User has approved your plan. You can now start coding.');
            // What the user wants of the plan instead is done in the place of the rest
            if (verdict?.behavior === 'deny') return act(stepsIn(verdict.message));
            break;
          }
          case 'use': {
            const [tool, ...input] = said.split(' ');
            const given = JSON.parse(input.join(' ') || '{}');
            if (tool === 'Agent') await startAgent(given);
            else if (tool === 'mcp__asker__wants') await use(tool, given, wantName, { asks: false });
            else if (tool === 'Bash' && given.run_in_background) await leaveRunning(given);
            else if (tool !== 'EnterPlanMode') throw new Error(`The fake Claude Code can not be had to use ${said}`);
            else {
              await use(tool, given, () => {
                goInto('plan');
                return 'Entered plan mode.';
              });
            }
            break;
          }
          case 'wait':
            await released(said);
            break;
          case 'recall':
            await write('text', `I was told: ${messagesIn(lines).map(gistOf).join(' | ')}`);
            break;
          case 'look':
            await write('text', sightOf([...above, taken].flatMap(imagesIn), [...above, taken].flatMap(mentionedIn)));
            break;
          case 'rules':
            await write('text', knownOf(said, option('--append-system-prompt'), messagesIn(lines)));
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
            await released('shorten');
            emit({ type: 'system', subtype: 'status', status: null, compact_result: 'success' });
            break;
          case 'mumble':
            mumble();
            stream();
            await ask();
            break;
          case 'fail':
            throw new TurnFailed(refusalOf(said));
          case 'die':
            process.stderr.write('fake-claude: gone\n');
            process.exit(3);
        }
        if (takesTool && !by) hasNews = false;
      }
    }

    try {
      if (hears) {
        hasNews = false;
        await act(left.slice(left.findIndex(({ verb }) => verb === 'hear') + 1));
      } else await act(stepsIn([...above.map(({ message }) => textIn(message.content)), called?.text ?? text].join('\n')));
      end();
      countAnswer();
      result({ subtype: 'success', is_error: false, result: answer });
    } catch (error) {
      if (!(error instanceof TurnFailed)) throw error;
      end();
      result({ subtype: 'success', is_error: true, result: error.message, api_error_status: 400, terminal_reason: 'api_error' });
    }
  }
}

/** The steps that it does with a tool, or with several at once */
const TAKE_A_TOOL = ['read', 'fetch', 'run', 'write', 'make', 'ask', 'wonder', 'delegate', 'plan', 'use'];

const textIn = (content) =>
  typeof content === 'string'
    ? content
    : content
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('\n');

/** The files that a line names after an `@`, as far as there are such: what is in them goes in their place, where its user typed it */
const mentionedIn = ({ message, client_composed: isComposed }) =>
  [...(isComposed ? '' : textIn(message.content)).matchAll(/(?:^|\s)@(\S+)/g)]
    .map(([, file]) => file)
    .filter((file) => fs.existsSync(file));

const imagesIn = ({ message: { content } }) =>
  typeof content === 'string'
    ? []
    : content.filter((b) => b.type === 'image').map(({ source }) => ({ mimeType: source.media_type, data: source.data }));

/** What its question tool is called with, to ask what a step says */
function questionsOf(words) {
  const { question, options } = questionIn(words);
  const choices = options.map((label) => ({ label, description: `Take ${label}` }));
  return { questions: [{ question, header: 'A choice', multiSelect: false, options: choices }] };
}

/**
 * The messages of the user's that a session holds, as its model is told them: each with the lines above it, and with the text of
 * what it calls. A tool's answers are none
 */
function messagesIn(lines) {
  const messages = [];
  let above = [];
  for (const { type, message, isMeta, queueTranscriptOnly } of lines) {
    const text = type === 'user' && textIn(message.content);
    if (!text) continue;
    if (queueTranscriptOnly) above.push(text);
    else if (isMeta) messages.push(`${messages.pop()}\n${text}`);
    else {
      messages.push([...above, text].join('\n'));
      above = [];
    }
  }
  return messages;
}

/** What `recall` says of a message: its script, or its last line */
const gistOf = (text) => scriptIn(text) ?? text.trim().split('\n').at(-1);
