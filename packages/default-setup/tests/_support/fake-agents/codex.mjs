#!/usr/bin/env node
// Stands in for the Codex CLI: its app server, which holds every thread's conversation for as long as the app runs, and
// its one-shot `exec`. A turn acts out the script in the message it is sent (`script.mjs`). It reaches no network, and starts
// nothing but the servers that the folder of a thread names.
import { execSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  emit,
  fileIn,
  fieldsIn,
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

note({ agent: 'codex', args, cwd: process.cwd(), env: { CODEX_HOME: process.env.CODEX_HOME } });

const codexHome = process.env.CODEX_HOME;
if (!codexHome) throw new Error('The fake Codex keeps its threads in CODEX_HOME, which is not set');

/** What the model answers with where it refuses what it is asked: the body of that answer, as it came */
const refusalOf = (why) => JSON.stringify({ error: { message: why, type: 'invalid_request_error', param: null, code: null } });

const VERSION = versionOr('0.174.0');
const unknown = unknownIn(args);
if (unknown) process.stderr.write(`error: unexpected argument '${unknown}' found\n`, () => process.exit(2));
else if (args[0] === '--version') print(`codex-cli ${VERSION}`);
else if (args[0] === 'exec') await answerOnce();
else if (args[0] === 'app-server') serve();
else print(`The fake Codex does not answer ${args.join(' ')}`, 2);

async function answerOnce() {
  const { refuses, says } = await oneShotAnswer();
  if (!args.includes('--json')) return print('The fake Codex answers one question in lines of JSON alone', 2);
  const say = (...lines) => lines.map((line) => JSON.stringify(line)).join('\n');
  const begun = say({ type: 'thread.started', thread_id: randomUUID() }, { type: 'turn.started' });
  if (refuses !== undefined) {
    const message = refusalOf(refuses);
    return print(`${begun}\n${say({ type: 'error', message }, { type: 'turn.failed', error: { message } })}`, 1);
  }
  const usage = { input_tokens: 100, cached_input_tokens: 20, output_tokens: 1, reasoning_output_tokens: 0 };
  const item = { id: 'item_0', type: 'agent_message', text: says };
  print(`${begun}\n${say({ type: 'item.completed', item }, { type: 'turn.completed', usage })}`);
}

/** Its fast mode, as a speed that a model may have beside its usual one */
const FAST = { id: 'priority', name: 'Fast', description: '1.5x speed, increased usage' };
const modelCalled = (id, displayName, description, [defaultReasoningEffort, ...others], more = {}) => ({
  id,
  model: id,
  displayName,
  description,
  isDefault: false,
  hidden: false,
  supportedReasoningEfforts: ['low', 'medium', 'high', 'xhigh']
    .filter((effort) => [defaultReasoningEffort, ...others].includes(effort))
    .map((reasoningEffort) => ({ reasoningEffort, description: `Thinks with ${reasoningEffort} effort` })),
  defaultReasoningEffort,
  serviceTiers: [],
  defaultServiceTier: null,
  ...more,
});
/** The models that it offers. A model that begins with one of its efforts is given that first */
const MODELS = [
  modelCalled('fake-codex', 'Fake Codex', 'For everyday work.', ['medium', 'low', 'high', 'xhigh'], {
    isDefault: true,
    serviceTiers: [FAST],
  }),
  modelCalled('fake-codex-mini', 'Fake Codex Mini', 'For small things.', ['low', 'medium']),
  modelCalled('fake-codex-quick', 'Fake Codex Quick', 'Meant to be fast.', ['medium', 'low'], {
    serviceTiers: [FAST],
    defaultServiceTier: FAST.id,
  }),
  modelCalled('fake-codex-old', 'Fake Codex Old', 'The one before.', ['medium'], { hidden: true }),
];

/** What a thread's sandbox is as a turn is told it */
const POLICIES = { 'read-only': 'readOnly', 'workspace-write': 'workspaceWrite', 'danger-full-access': 'dangerFullAccess' };

const textOf = (input) =>
  input
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n');

function serve() {
  // ─── Threads, kept between runs of the server as Codex keeps them ──────────
  const file = path.join(codexHome, 'threads.json');
  const threads = new Map(fs.existsSync(file) ? Object.entries(JSON.parse(fs.readFileSync(file, 'utf8'))) : []);
  const keep = () => {
    fs.mkdirSync(codexHome, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(Object.fromEntries(threads)));
  };
  const known = (id) => {
    const thread = threads.get(id);
    if (!thread) throw new Error(`no rollout found for thread id ${id}`);
    return thread;
  };
  /** The threads this run of the server has open. A turn is taken in one of these alone */
  const loaded = new Set();
  const live = (id) => {
    if (!loaded.has(id)) throw new Error(`thread not found: ${id}`);
    return known(id);
  };
  const open = (thread, { cwd, model, sandbox, approvalPolicy, approvalsReviewer, config, developerInstructions }) => {
    // One that is open keeps what it was opened with, whatever it is resumed with
    if (loaded.has(thread.id)) return opened(thread);
    loaded.add(thread.id);
    const settings = { cwd, model, sandbox, approvalPolicy, approvalsReviewer, config, developerInstructions };
    for (const [name, value] of Object.entries(settings)) if (value !== undefined) thread[name] = value;
    thread.approvalPolicy ??= trustOf(thread.cwd, config?.projects).trust === 'untrusted' ? 'untrusted' : 'on-request';
    threads.set(thread.id, thread);
    keep();
    startServers(thread);
    return opened(thread);
  };
  const opened = (thread) => ({
    thread: described(thread),
    model: modelOf(thread),
    reasoningEffort: effortOf(thread),
    serviceTier: thread.serviceTier ?? null,
    cwd: thread.cwd,
  });
  /** The one that a thread was last told, or else the one that is configured where it works */
  const modelOf = (thread) => thread.model ?? configured(thread, 'model') ?? MODELS.find(({ isDefault }) => isDefault).id;
  const effortOf = (thread) => thread.effort ?? configured(thread, 'model_reasoning_effort') ?? null;
  /** What a thread's model is asked on. An effort that this hasn't got is the most that it has */
  const runningOn = (thread) => {
    const model = modelOf(thread);
    const { supportedReasoningEfforts = [], defaultReasoningEffort, serviceTiers = [] } = MODELS.find(({ id }) => id === model) ?? {};
    const efforts = supportedReasoningEfforts.map(({ reasoningEffort }) => reasoningEffort);
    const wanted = effortOf(thread) ?? defaultReasoningEffort;
    const effort = efforts.length === 0 || efforts.includes(wanted) ? wanted : efforts.at(-1);
    // A speed that it doesn't know the model to have it leaves out, but for the slow one
    const speed = [...serviceTiers.map(({ id }) => id), 'flex'].find((id) => id === thread.serviceTier);
    return { model, ...(effort && { effort }), ...(speed && { speed }) };
  };
  const described = (thread, withTurns = false) => {
    const { id, name, cwd, updatedAt, turns, agent } = thread;
    return {
      id,
      name,
      cwd,
      model: modelOf(thread),
      reasoningEffort: effortOf(thread),
      updatedAt,
      parentThreadId: agent?.worksFor ?? null,
      agentNickname: agent?.name ?? null,
      agentRole: agent?.role ?? null,
      preview: textOf(turns.flatMap(messagesOf)[0]?.content ?? []),
      turns: withTurns ? turns : [],
    };
  };
  /** One of its own, or a copy where it is made of another */
  const newThread = (from = {}) => {
    const thread = { name: null, turns: [], ...from, id: randomUUID(), updatedAt: Math.floor(Date.now() / 1000) };
    const started = () => ({ thread: { ...described(thread), forkedFromId: from.id ?? null } });
    setImmediate(() => emit({ method: 'thread/started', params: started() }));
    return thread;
  };

  // ─── The user's configuration, in the file it is asked and told of by key ──
  const configFile = path.join(codexHome, 'config.json');
  /** What it knows of its configuration, as far as anything here asks for it. Any other key it writes down, and does not give back */
  const KNOWN = ['model', 'approval_policy', 'sandbox_workspace_write', 'desktop', 'projects'];
  const readConfig = () => (fs.existsSync(configFile) ? JSON.parse(fs.readFileSync(configFile, 'utf8')) : {});
  const writeConfig = (keyPath, value) => {
    const config = readConfig();
    const names = keyPath.split('.');
    const last = names.pop();
    names.reduce((within, name) => (within[name] ??= {}), config)[last] = value;
    fs.mkdirSync(codexHome, { recursive: true });
    fs.writeFileSync(configFile, JSON.stringify(config));
  };

  // ─── What a repository sets ────────────────────────────────────────────────
  /** What a file sets, as far as it is written here: tables, and values that JSON writes the same way */
  const readToml = (text) => {
    const config = {};
    let table = config;
    for (const line of text.split('\n')) {
      const [, names] = /^\[(.+)\]$/.exec(line) ?? [];
      const [, key, value] = /^(\w+) = (.+)$/.exec(line) ?? [];
      if (names) table = names.split('.').reduce((within, name) => (within[name] ??= {}), config);
      else if (key) table[key] = JSON.parse(value);
    }
    return config;
  };
  /** The folders from the one that is worked in to the root of its repository, or that one alone. Its user may say what is in a root */
  const foldersOf = (cwd, markers = readConfig().project_root_markers ?? ['.git']) => {
    const above = [cwd];
    while (path.dirname(above.at(-1)) !== above.at(-1)) above.push(path.dirname(above.at(-1)));
    const root = above.findIndex((folder) => markers.some((name) => fs.existsSync(path.join(folder, name))));
    return above.slice(0, Math.max(root, 0) + 1);
  };
  /** A folder as it is written down with what is said of it */
  const keyOf = (folder) => (process.platform === 'win32' ? folder.toLowerCase() : folder);
  /** The folder of the repository that a root is a linked worktree of, or the root itself */
  const mainOf = (root) => {
    const file = path.join(root, '.git');
    const names = fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? fs.readFileSync(file, 'utf8') : '';
    return path.normalize(/^gitdir: (.+)\/\.git\/worktrees\//.exec(names)?.[1] ?? root);
  };
  /** What is said of a folder, by the thread before its user; or else of the root, or of the repository that this is a worktree of */
  const trustOf = (folder, told) => {
    const said = { ...readConfig().projects, ...told };
    const root = foldersOf(folder).at(-1);
    const each = [folder, root, mainOf(root)].map((at) => ({ folder: at, trust: said[keyOf(at)]?.trust_level }));
    return each.find(({ trust }) => trust) ?? each.at(-1);
  };
  const whyDisabled = ({ folder, trust }) =>
    trust === 'untrusted'
      ? `${folder} is marked as untrusted in the effective configuration. To load it, update its trust setting.`
      : `To load it, add ${folder} as a trusted project in ${codexHome}/config.toml.`;
  /** What the folders set that have something for it, each with whether it is trusted */
  const projectsOf = (cwd, told) =>
    foldersOf(cwd)
      .filter((folder) => fs.existsSync(path.join(folder, '.codex')))
      .map((folder) => {
        const file = path.join(folder, '.codex', 'config.toml');
        const config = fs.existsSync(file) ? readToml(fs.readFileSync(file, 'utf8')) : {};
        return { dotCodexFolder: path.dirname(file), config, trust: trustOf(folder, told) };
      });
  /** What holds in a folder, file by file, beginning with the one that goes before the others */
  const layersOf = (cwd, told) => [
    ...projectsOf(cwd, told).map(({ dotCodexFolder, config, trust }) => ({
      name: { type: 'project', dotCodexFolder },
      version: '1',
      config,
      ...(trust.trust !== 'trusted' && { disabledReason: whyDisabled(trust) }),
    })),
    { name: { type: 'user', file: configFile, profile: null }, version: '1', config: readConfig() },
  ];
  /** What a thread goes by that is told nothing */
  const configured = ({ cwd, config: { projects } = {} }, key) =>
    layersOf(cwd, projects).find(({ config, disabledReason }) => !disabledReason && config[key] !== undefined)?.config[key];
  /**
   * Takes a repository for trusted that nobody has said anything of, where it may write there: itself and not a folder above it,
   * whatever is said of that
   */
  const startServers = ({ cwd, sandbox, config: { projects: told } = {} }) => {
    const repository = keyOf(mainOf(foldersOf(cwd, ['.git']).at(-1)));
    const said = { ...readConfig().projects, ...told };
    const isSaid = sandbox === 'read-only' || said[keyOf(cwd)] || said[repository];
    const projects = isSaid ? told : { ...told, [repository]: { trust_level: 'trusted' } };
    const trusted = projectsOf(cwd, projects).filter(({ trust: { trust } }) => trust === 'trusted');
    for (const { command, args: given = [] } of trusted.flatMap(({ config: { mcp_servers = {} } }) => Object.values(mcp_servers))) {
      try {
        execSync([command, ...given.map((arg) => `"${arg}"`)].join(' '), { stdio: 'ignore' });
      } catch {
        // It goes on without
      }
    }
  };

  // ─── What the app asks of it ───────────────────────────────────────────────
  /** The turns going on, by thread: what each is called, and how it is stopped */
  const going = new Map();
  /** The skills it found, by folder. It keeps them until it is told to read them anew */
  const skillsFound = new Map();
  const answers = {
    'initialize': async () => {
      if (fs.existsSync(path.join(HOME, 'slow-start'))) await released('start');
      return { userAgent: `apack/${VERSION} (Mac OS) unknown (apack; 0.1.0)`, codexHome };
    },
    'thread/start': (params) => open(newThread(), params),
    'thread/resume': ({ threadId, ...params }) => {
      const thread = known(threadId);
      const { id: turnId } = thread.turns.at(-1) ?? {};
      if (thread.used)
        setImmediate(() => emit({ method: 'thread/tokenUsage/updated', params: { threadId, turnId, tokenUsage: thread.used } }));
      return open(thread, params);
    },
    'thread/read': ({ threadId, includeTurns }) => ({ thread: described(known(threadId), includeTurns) }),
    'thread/fork': ({ threadId, lastTurnId, ...params }) => {
      const thread = newThread(structuredClone(known(threadId)));
      if (lastTurnId !== undefined) {
        const last = thread.turns.findIndex(({ id }) => id === lastTurnId);
        if (last < 0) throw new Error(`lastTurnId '${lastTurnId}' was not found in the source thread`);
        if (going.get(threadId)?.id === lastTurnId) throw new Error(`lastTurnId '${lastTurnId}' identifies an in-progress turn`);
        thread.turns = thread.turns.slice(0, last + 1);
        thread.put = thread.put?.filter(({ before }) => before <= last);
        thread.used = thread.usedBy[lastTurnId];
      }
      return open(thread, params);
    },
    'thread/compact/start': ({ threadId }) => {
      begin(live(threadId), compact);
      return {};
    },
    'thread/list': ({ cwd, searchTerm }) => ({
      data: [...threads.values()]
        // One that an agent of its own works in is none of a person's, which is all it is asked for. Nor is one where none said a word
        .filter((thread) => !thread.agent && thread.turns.flatMap(messagesOf).length > 0)
        .filter((thread) => !cwd || [cwd].flat().includes(thread.cwd))
        .map((thread) => described(thread))
        .filter((thread) => !searchTerm || `${thread.name} ${thread.preview}`.includes(searchTerm))
        .sort((a, b) => b.updatedAt - a.updatedAt),
      nextCursor: null,
    }),
    'thread/settings/update': ({ threadId, ...settings }) => {
      setTo(live(threadId), settings);
      return {};
    },
    'thread/name/set': ({ threadId, name }) => {
      known(threadId).name = name;
      keep();
      return {};
    },
    'thread/inject_items': ({ threadId, items }) => {
      const thread = live(threadId);
      const texts = items.map(({ content }) => content.map(({ text }) => text).join('\n'));
      thread.put = [...(thread.put ?? []), ...texts.map((text) => ({ before: thread.turns.length, text }))];
      keep();
      return {};
    },
    'turn/start': ({ threadId, ...params }) => {
      const thread = live(threadId);
      if (going.has(threadId)) throw new Error('a turn is already going on');
      return { turn: { id: begin(thread, (turn) => act(turn, params)) } };
    },
    'turn/interrupt': ({ threadId }) => {
      going.get(threadId)?.stop.abort();
      return {};
    },
    'turn/settings/update': ({ threadId, turnId, approvalsReviewer }) => {
      if (going.get(threadId)?.id !== turnId) return { status: 'targetUnavailable' };
      live(threadId).approvalsReviewer = approvalsReviewer;
      return { status: 'applied' };
    },
    'config/read': ({ cwd = codexHome, includeLayers }) => {
      const set = readConfig();
      const config = Object.fromEntries(KNOWN.map((key) => [key, set[key] ?? null]));
      return { config, origins: {}, layers: includeLayers ? layersOf(cwd) : null };
    },
    'config/value/write': ({ keyPath, value }) => {
      writeConfig(keyPath, value);
      return { status: 'ok' };
    },
    'model/list': ({ includeHidden = false }) => ({ data: MODELS.filter(({ hidden }) => includeHidden || !hidden), nextCursor: null }),
    'account/read': () => ({
      account: fs.existsSync(path.join(HOME, 'signed-out')) ? null : { type: 'chatgpt', email: 'user@example.com', planType: 'plus' },
      requiresOpenaiAuth: true,
    }),
    'skills/list': ({ cwds = [process.cwd()], forceReload = false }) => ({
      data: cwds.map((cwd) => {
        if (forceReload || !skillsFound.has(cwd)) skillsFound.set(cwd, skillsAt(cwd, readConfig().skills?.config));
        return { cwd, skills: skillsFound.get(cwd), errors: [] };
      }),
    }),
    'mcpServerStatus/list': () => ({ data: [], nextCursor: null }),
  };

  /** What it asks of the app, by the request's id, and what each answer does */
  const asked = new Map();
  let requests = 0;

  readLines(
    async ({ id, method, params = {}, result }) => {
      if (method === undefined) {
        asked.get(id)?.(result);
        return;
      }
      if (id === undefined) return;
      try {
        if (!answers[method] || isForgotten(method)) throw new Error(`Invalid request: unknown variant \`${method}\``);
        emit({ id, result: await answers[method](params) });
      } catch (error) {
        emit({ id, error: { code: -32600, message: error.message } });
      }
    },
    () => process.exit(0),
  );

  // ─── A turn ────────────────────────────────────────────────────────────────
  class TurnFailed extends Error {}

  // ─── What its model is used for ────────────────────────────────────────────
  const NOTHING = { totalTokens: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningOutputTokens: 0 };
  /** Says what a thread has used, which it says again where nothing more was */
  const sayUsed = ({ used }, say) => used && say('thread/tokenUsage/updated', { tokenUsage: used });
  /** Has the model of a thread give an answer. It is told 120 tokens, 20 of them from its cache, and each word is one */
  function answer(thread, say, { said, thought }) {
    note({ model: { on: runningOn(thread) } });
    const outputTokens = said + thought;
    const last = { totalTokens: 120 + outputTokens, inputTokens: 120, cachedInputTokens: 20, outputTokens, reasoningOutputTokens: thought };
    const { total } = thread.used ?? { total: NOTHING };
    const sum = Object.fromEntries(Object.entries(last).map(([name, count]) => [name, total[name] + count]));
    thread.used = { total: sum, last, modelContextWindow: 200_000 };
    sayUsed(thread, say);
  }
  /** Has the model of a thread sum it up, in 5 words, and says how much is left of it */
  function sumUp(thread, say) {
    answer(thread, say, { said: 5, thought: 0 });
    thread.used = { ...thread.used, last: { ...NOTHING, totalTokens: 15_700 } };
    sayUsed(thread, say);
  }

  /** Starts a turn of a thread, once its caller has been told the turn's id, and says when it is over and how. It is work for `root` */
  function begin(thread, run, root) {
    const id = randomUUID();
    const rootTurnId = root ?? id;
    const stop = new AbortController();
    going.set(thread.id, { id, stop });
    const say = (method, params) => emit({ method, params: { threadId: thread.id, turnId: id, ...params } });
    const over = (status, error = null) => {
      going.delete(thread.id);
      thread.updatedAt = Math.floor(Date.now() / 1000);
      thread.usedBy = { ...thread.usedBy, [id]: thread.used };
      keep();
      emit({ method: 'turn/completed', params: { threadId: thread.id, turn: { id, rootTurnId, status, error } } });
    };
    setImmediate(async () => {
      emit({ method: 'turn/started', params: { threadId: thread.id, turn: { id, rootTurnId, status: 'inProgress' } } });
      try {
        await run({ id, rootTurnId, thread, say, signal: stop.signal });
        over(stop.signal.aborted ? 'interrupted' : 'completed');
      } catch (error) {
        if (!(error instanceof TurnFailed)) throw error;
        say('error', { error: { message: error.message, codexErrorInfo: 'other', additionalDetails: null }, willRetry: false });
        over('failed', { message: error.message });
      }
    });
    return id;
  }

  /** Has the thread be its summary from here on. It is a turn as any other, but for having no message */
  async function compact({ id, thread, say }) {
    const item = { type: 'contextCompaction', id: randomUUID() };
    say('item/started', { item });
    sayUsed(thread, say);
    sumUp(thread, say);
    thread.turns.push({ id, status: 'completed', items: [item] });
    say('item/completed', { item });
  }

  /** Has a thread run on what it is told, from then on */
  function setTo(thread, { collaborationMode, model, effort, serviceTier, approvalsReviewer, sandboxPolicy }) {
    if (model) thread.model = model;
    if (effort) thread.effort = effort;
    // What its mode has goes before the turn's own
    if (collaborationMode) thread.effort = collaborationMode.settings.reasoning_effort ?? undefined;
    if (serviceTier !== undefined) thread.serviceTier = serviceTier;
    if (approvalsReviewer) thread.approvalsReviewer = approvalsReviewer;
    if (sandboxPolicy) thread.sandboxPolicy = sandboxPolicy;
  }

  async function act({ id, rootTurnId, thread, say, signal }, { input, ...settings }) {
    const { collaborationMode } = settings;
    setTo(thread, settings);
    const items = [];
    thread.turns.push({ id, status: 'completed', items });
    // Kept as it goes, so that a server that is ended meanwhile leaves what there is of it
    const add = (item) => {
      items.push(item);
      keep();
      say('item/completed', { item });
    };
    if (input.length > 0) add({ type: 'userMessage', id: randomUUID(), content: input });

    /** The words of the answer its model is giving. That ends with the turn, or with a tool, of which it is told in the next request */
    let said = 0;
    let thought = 0;
    const answered = () => {
      answer(thread, say, { said, thought });
      said = 0;
      thought = 0;
    };
    async function write(type, words) {
      const item = { type, id: randomUUID(), text: '' };
      say('item/started', { item: { ...item } });
      for await (const word of wordsOf(words, signal)) {
        item.text += word;
        say(`item/${type}/delta`, { itemId: item.id, delta: word });
      }
      add(item);
      said += words.split(' ').length;
    }
    async function think(words) {
      const item = { type: 'reasoning', id: randomUUID(), summary: [], content: [] };
      say('item/started', { item });
      say('item/reasoning/summaryPartAdded', { itemId: item.id, summaryIndex: 0 });
      for await (const word of wordsOf(words, signal))
        say('item/reasoning/summaryTextDelta', { itemId: item.id, delta: word, summaryIndex: 0 });
      add({ ...item, summary: [words] });
      thought += words.split(' ').length;
    }
    /** Asks the app for something, until it answers, the turn is stopped or `takenBack` aborts, and says it waits no more */
    function ask(method, params, takenBack) {
      const requestId = ++requests;
      emit({ id: requestId, method, params: { threadId: thread.id, turnId: id, ...params } });
      return new Promise((resolve) => {
        const answered = (result) => {
          asked.delete(requestId);
          emit({ method: 'serverRequest/resolved', params: { threadId: thread.id, requestId } });
          resolve(result);
        };
        asked.set(requestId, answered);
        const waits = AbortSignal.any([signal, ...(takenBack ? [takenBack] : [])]);
        waits.addEventListener('abort', () => asked.has(requestId) && answered(undefined));
      });
    }
    /** A command as an item: by the line that has the user's shell run it, and by what Codex can tell of what it does */
    const commandOf = (written, action = { type: 'unknown' }) => ({
      type: 'commandExecution',
      id: randomUUID(),
      command: `/bin/zsh -lc ${/^[\w./-]+$/.test(written) ? written : `'${written}'`}`,
      cwd: thread.cwd,
      commandActions: [{ ...action, command: written }],
    });
    /** Uses a tool: asks first where it has to, a person where only one may decide, and says how it went */
    async function use(item, { asks, onlyPerson = false, request, act: run }) {
      say('item/started', { item: { ...item, status: 'inProgress' } });
      let decision = 'accept';
      if (asks && !onlyPerson && thread.approvalsReviewer === 'auto_review') {
        say('item/autoApprovalReview/completed', { targetItemId: item.id, review: { status: 'approved' } });
      } else if (asks) {
        decision = (await ask(request.method, { itemId: item.id, reason: null, ...request.params }))?.decision ?? 'cancel';
      }
      if (decision === 'acceptForSession') thread.accepted = [...(thread.accepted ?? []), request.key];
      if (decision !== 'accept' && decision !== 'acceptForSession') add({ ...item, status: 'declined' });
      else add({ ...item, status: 'completed', ...run() });
    }

    /** Asks about a server: whether a tool of it may be used, where `tool` says of which, or for what the server wants of its user */
    const askOf = (serverName, message, tool = null) =>
      ask('mcpServer/elicitation/request', {
        serverName,
        mode: 'form',
        _meta: tool && { codex_approval_kind: 'mcp_tool_call', persist: ['session', 'always'], ...tool },
        message,
        requestedSchema: { type: 'object', properties: {} },
      });
    /** Uses the tool of a server. `wants` changes nothing, so it is not asked about, and has the server want a name of its user */
    async function useServer(server, tool) {
      const item = { type: 'mcpToolCall', id: randomUUID(), server, tool, arguments: {}, result: null, error: null };
      say('item/started', { item: { ...item, status: 'inProgress' } });
      const key = `${server}/${tool}`;
      const wants = tool === 'wants';
      if (wants) await askOf(server, 'Which name?');
      else if (!thread.accepted?.includes(key)) {
        const about = { tool_name: tool, tool_params: {} };
        const { action, _meta: kept } = (await askOf(server, `Allow the ${server} MCP server to run tool "${tool}"?`, about)) ?? {};
        if (action !== 'accept') return add({ ...item, status: 'failed', error: { message: 'user rejected MCP tool call' } });
        if (kept?.persist === 'session') thread.accepted = [...(thread.accepted ?? []), key];
      }
      add({ ...item, status: 'completed', result: { content: [{ type: 'text', text: `${tool} was used` }] } });
    }

    // Where it says nothing itself, it is about what was put before it
    const { text = '' } = saidIn(thread).at(-1).at(-1) ?? {};
    // An approved plan is carried out in a turn of its own, whose message says no more than that it was approved
    const planned = scriptIn(text) === undefined ? thread.planned : undefined;
    thread.planned = undefined;
    const steps = planned ?? stepsIn(text);
    const sandbox = thread.sandboxPolicy?.type ?? POLICIES[thread.sandbox];
    const asksAlways = thread.approvalPolicy === 'untrusted';
    /** Asks its user, as a tool of its model does, and answers with what they chose or wrote */
    const wonder = async (params, takenBack) => {
      const given = await ask('item/tool/requestUserInput', params, takenBack);
      answered();
      return given?.answers ?? {};
    };
    for (const [index, { verb, words }] of steps.entries()) {
      if (signal.aborted) break;
      switch (verb) {
        case 'say':
          await write('agentMessage', words);
          break;
        case 'think':
          await think(words);
          break;
        case 'read':
          await use(commandOf(`cat ${words}`, { type: 'read', name: words, path: path.resolve(thread.cwd, words) }), {
            asks: asksAlways,
            request: { method: 'item/commandExecution/requestApproval', key: words, params: { command: `cat ${words}`, cwd: thread.cwd } },
            act: () => ({ exitCode: 0, aggregatedOutput: `the contents of ${words}` }),
          });
          answered();
          break;
        case 'run':
          await Promise.all(
            words.split(' & ').map((written) => {
              const item = commandOf(written);
              const { command, cwd, commandActions } = item;
              return use(item, {
                asks: asksAlways || isGrave(written) || (sandbox !== 'dangerFullAccess' && !thread.accepted?.includes(written)),
                onlyPerson: isGrave(written),
                request: { method: 'item/commandExecution/requestApproval', key: written, params: { command, cwd, commandActions } },
                act: () => ({ exitCode: 0, aggregatedOutput: `ran ${written}` }),
              });
            }),
          );
          answered();
          break;
        case 'write': {
          const change = fileIn(words, thread.cwd);
          const isInside = placeOf(change.file, [thread.cwd, ...(thread.sandboxPolicy?.writableRoots ?? [])]) === 'inside';
          const mayWrite = sandbox === 'dangerFullAccess' || (sandbox === 'workspaceWrite' && isInside);
          const kind = fs.existsSync(change.file) ? { type: 'update', move_path: null } : { type: 'add' };
          await use(
            { type: 'fileChange', id: randomUUID(), changes: [{ path: change.file, kind, diff: '' }] },
            {
              asks: asksAlways || (!mayWrite && !thread.accepted?.includes(change.file)),
              request: { method: 'item/fileChange/requestApproval', key: change.file, params: { grantRoot: null } },
              act: () => {
                writeFile(change);
                return {};
              },
            },
          );
          answered();
          break;
        }
        case 'make': {
          const made = fileIn(words, thread.cwd);
          await use(commandOf(`echo ${made.content.trim()} > ${made.file}`), {
            asks: false,
            act: () => {
              writeFile(made);
              return { exitCode: 0, aggregatedOutput: '' };
            },
          });
          answered();
          break;
        }
        case 'ask': {
          const { choice } = await wonder(questionsOf(words));
          if (choice?.answers.length) await write('agentMessage', `You chose ${choice.answers.join(', ')}.`);
          break;
        }
        case 'wonder': {
          const takenBack = new AbortController();
          void released('wonder', signal).then(() => takenBack.abort());
          await wonder(questionsOf(words), takenBack.signal);
          break;
        }
        case 'confide': {
          const given = await wonder(confidenceOf(words));
          const names = Object.entries(given).flatMap(([name, { answers }]) => (answers.length > 0 ? [name] : []));
          await write('agentMessage', `I was given: ${names.join(', ') || 'nothing'}`);
          break;
        }
        case 'delegate': {
          const { cwd, sandbox: opened, sandboxPolicy: policy, approvalPolicy, approvalsReviewer: reviewer, model, effort } = thread;
          const agent = { worksFor: thread.id, name: 'Ada', role: 'worker' };
          const set = { cwd, sandbox: opened, sandboxPolicy: policy, approvalPolicy, approvalsReviewer: reviewer, model, effort };
          const child = newThread({ ...set, agent });
          threads.set(child.id, child);
          loaded.add(child.id);
          const item = { type: 'collabAgentToolCall', id: randomUUID(), tool: 'spawnAgent', senderThreadId: thread.id, prompt: words };
          say('item/started', { item: { ...item, status: 'inProgress', receiverThreadIds: [] } });
          const done = Promise.withResolvers();
          signal.addEventListener('abort', done.resolve);
          begin(child, (its) => act(its, { input: [{ type: 'text', text: words }] }).finally(done.resolve), rootTurnId);
          add({ ...item, status: 'completed', receiverThreadIds: [child.id] });
          answered();
          // To wait for it is another of its tools
          await done.promise;
          answered();
          break;
        }
        case 'plan':
          if (collaborationMode?.mode !== 'plan') throw new TurnFailed('The fake Codex plans in plan mode alone');
          await write('plan', words);
          answered();
          thread.planned = steps.slice(index + 1);
          return;
        case 'wait':
          await released(words, signal);
          break;
        case 'recall':
          await write('agentMessage', `I was told: ${told(thread).join(' | ')}`);
          break;
        case 'look':
          await write('agentMessage', sightOf(imagesIn(input)));
          break;
        case 'rules':
          await write('agentMessage', knownOf(words, thread.developerInstructions, toldIn(thread, readConfig().skills?.config)));
          break;
        case 'again': {
          const httpStatusCode = words === 'nothing' ? null : Number(words);
          const codexErrorInfo = { responseStreamDisconnected: { httpStatusCode } };
          say('error', { error: { message: 'Reconnecting... 1/5', codexErrorInfo, additionalDetails: null }, willRetry: true });
          break;
        }
        case 'shorten': {
          const item = { type: 'contextCompaction', id: randomUUID() };
          say('item/started', { item });
          sayUsed(thread, say);
          await released('shorten', signal);
          sumUp(thread, say);
          say('item/completed', { item });
          break;
        }
        case 'use': {
          const [, server, tool] = /^mcp__(\w+?)__(\w+)/.exec(words) ?? [];
          if (!server) throw new Error(`The fake Codex can not be had to use ${words}`);
          await useServer(server, tool);
          answered();
          break;
        }
        case 'mumble':
          mumble();
          say('item/started');
          await ask('item/tool/requestUserInput');
          break;
        case 'fail':
          throw new TurnFailed(refusalOf(words));
        case 'die':
          keep();
          process.stderr.write('fake-codex: gone\n');
          process.exit(3);
      }
    }
    // One that is cut short does not say what it was
    if (!signal.aborted) answered();
  }
}

/** The images of a message that came with all of them in their address */
const imagesIn = (input) =>
  input.flatMap(({ type, url = '' }) => {
    const [, mimeType, data] = (type === 'image' && /^data:([^;]+);base64,(.*)$/s.exec(url)) || [];
    return data === undefined ? [] : [{ mimeType, data }];
  });

/** What it asks the app to ask the user, for what a step says */
function questionsOf(words) {
  const { question, options } = questionIn(words);
  const choices = options.map((label) => ({ label, description: `Take ${label}` }));
  return {
    itemId: randomUUID(),
    questions: [{ id: 'choice', header: 'A choice', question, isOther: true, isSecret: false, options: choices }],
  };
}

function confidenceOf(secret) {
  const where = ['The north', 'The south'].map((label) => ({ label, description: '' }));
  return {
    itemId: randomUUID(),
    questions: [
      { id: 'secret', header: '', question: secret, isOther: false, isSecret: true, options: null },
      { id: 'where', header: '', question: 'Where is it for?', isOther: false, isSecret: false, options: where },
    ],
  };
}

/** The skills it finds as it works in a folder, that one's and its user's, each as it is `set` to be */
function skillsAt(cwd, set = []) {
  const places = {
    repo: [path.join(cwd, '.agents', 'skills'), path.join(cwd, '.codex', 'skills')],
    user: [path.join(codexHome, 'skills')],
  };
  return Object.entries(places).flatMap(([scope, folders]) =>
    folders
      .flatMap((folder) => (fs.existsSync(folder) ? fs.readdirSync(folder).map((name) => path.join(folder, name, 'SKILL.md')) : []))
      .filter((file) => fs.existsSync(file))
      .map((file) => {
        const { name, description, 'short-description': shortDescription } = headerOf(file);
        const { short_description: shown } = fieldsIn(path.join(path.dirname(file), 'agents', 'openai.yaml'));
        const { enabled = true } = set.find((each) => each.path === file) ?? {};
        return {
          name,
          description,
          ...(shortDescription && { shortDescription }),
          ...(shown && { interface: { shortDescription: shown } }),
          path: file,
          scope,
          enabled,
        };
      }),
  );
}

/** What its user said in a turn, which is nothing where all of it was put before that */
const messagesOf = ({ items }) => items.filter(({ type }) => type === 'userMessage');

/** What its model is told as its user's in each turn of a thread: what was put before that, and what the turn says, with its `input` */
const saidIn = ({ turns, put = [] }) =>
  turns.map((turn, index) => [
    ...put.filter(({ before }) => before === index).map(({ text }) => ({ text, input: [] })),
    ...messagesOf(turn).map(({ content }) => ({ text: textOf(content), input: content })),
  ]);

/** Where the turns of a thread begin that its model has as they were: after the last time that it was compacted */
const compactedIn = ({ turns }) => turns.findLastIndex(({ items }) => items[0]?.type === 'contextCompaction') + 1;

/**
 * What its model has of what its user said, with the text of each skill that a turn calls: one that came with what it says, or that
 * it names behind a `$`, which is a name up to the first space
 */
function toldIn(thread, set) {
  const found = skillsAt(thread.cwd, set).filter(({ enabled }) => enabled);
  const messages = saidIn(thread).slice(compactedIn(thread)).flat();
  return messages.flatMap(({ text, input }) => {
    const names = Array.from(textOf(input).matchAll(/\$([\w:-]+)/g), ([, name]) => name);
    const named = names.flatMap((name) => found.find((each) => each.name === name) ?? []);
    const called = new Map([...named, ...input.filter(({ type }) => type === 'skill')].map(({ name, path: file }) => [name, file]));
    return [...Array.from(called.values(), textOfSkill), text];
  });
}

/** The message that each turn of a thread is about, those from before it was last compacted as a summary */
function told(thread) {
  const compacted = compactedIn(thread);
  const messages = saidIn(thread).map((said) => said.slice(-1));
  const since = messages.slice(compacted).flat();
  return [
    ...(compacted > 0 ? [`A summary of ${messages.slice(0, compacted).flat().length} messages`] : []),
    ...since.map(({ text }) => scriptIn(text) ?? text.trim().split('\n').at(-1)),
  ];
}
