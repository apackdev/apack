// The Codex app server: one process, started when something of Codex's is needed first and kept for every session from
// then on. It answers what it is asked, says what the turns of its threads do, and asks for what the user has to answer.
import { getAppVersion } from '@apackdev/sdk/utils';
import { createLogger } from '@apackdev/sdk/events';
import { answerWhileWorking } from '@apackdev/sdk/progress';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { describeEnd, hearLines, startAgent } from '../../agent-process.ts';
import { assertNewEnough } from '../../versions.ts';
import { codex } from './program.ts';
import { UNANSWERED, type CodexMethods, type CodexNotification, type CodexRequest } from './protocol.ts';
import { filesIn } from './tools.ts';
import { createUsageReader, type Used, type UsageReader } from './usage.ts';

const logger = createLogger('codex');

/** JSON-RPC's code for a request its receiver does not know */
const METHOD_NOT_FOUND = -32601;

export interface AppServer {
  request<Method extends keyof CodexMethods>(
    method: Method,
    params: CodexMethods[Method]['takes'],
  ): Promise<CodexMethods[Method]['answers']>;
  /** Answers something it asked */
  answer(requestId: number, result: object): void;
  /** Hears what it says and asks of a thread, until the function this returns is called */
  listen(threadId: string, listener: ThreadListener): () => void;
  /** The threads it has open, with what each was opened on */
  readonly open: Map<string, OpenThread>;
  /** Is told of what a thread is a copy, for what it uses to be counted from there */
  readonly usage: Pick<UsageReader, 'copied'>;
  close(): void;
}

export interface ThreadListener {
  heard(notification: CodexNotification): void;
  /** A model was used for the thread: for its own agent, or for one that works for it */
  used(used: Used): void;
  /** The thread's agent asks something, or one that works for it */
  asked(request: CodexRequest, by: Asker): void;
  /** The server is gone, and all that went on in it */
  gone(reason: string): void;
}

/** Who asks something, with what its request does not say */
export interface Asker {
  /** The agent, where it is one that Codex started for the thread's own, and what it is called */
  agent?: { name?: string };
  /** The files it would change, where it asks for that */
  files: string[];
}

/** Something that an agent asks which Codex started, and who was told of it, once that is known */
interface AskedForAgent {
  request: CodexRequest;
  listener?: ThreadListener;
}

export interface OpenThread {
  /** What only opening it could set (`threads.ts`) */
  openedOn: string;
  /** What it is on: what the server said as it opened it, or what a turn of it was told since */
  model?: string;
}

/** A line from the server: an answer to a request, something it asks or something it says */
interface ServerLine {
  id?: number | null;
  method?: string;
  params?: { threadId?: string };
  result?: unknown;
  error?: { message?: string } | null;
}

let running: Promise<AppServer> | undefined;

/** The app server, started where there is none. Everyone who needs it while it starts waits for the same one */
export function connect(): Promise<AppServer> {
  if (running) return running;
  const starting = begin(() => {
    if (running === starting) running = undefined;
  });
  running = starting;
  return starting;
}

/** Ends the app server, and the turns that go on in it */
export function disconnect(): void {
  running?.then(
    (server) => server.close(),
    () => undefined,
  );
  running = undefined;
}

async function begin(onGone: () => void): Promise<AppServer> {
  const server = await startAgent(codex, ['app-server', '--listen', 'stdio://'], {}).catch((error: unknown) => {
    onGone();
    throw error;
  });
  /** What it was asked and has not answered */
  const waiting = new Map<number, { resolve(answer: unknown): void; reject(error: Error): void }>();
  const listeners = new Map<string, ThreadListener>();
  const open = new Map<string, OpenThread>();
  /** The files that the turn of each thread changes, by item: what asks for a change to be allowed names the item alone */
  const changing = new Map<string, Map<string, string[]>>();
  /** What agents ask that Codex started, until it is answered, by the request's id */
  const ofAgents = new Map<number, AskedForAgent>();
  const usage = createUsageReader();
  let requests = 0;

  const request: AppServer['request'] = (method, params) => {
    const answer = new Promise<unknown>((resolve, reject) => {
      const id = ++requests;
      waiting.set(id, { resolve, reject });
      if (!server.write({ id, method, params })) reject(new Error('Codex is no longer running'));
    });
    return answerWhileWorking(answer, { work: server.work, what: 'Codex' });
  };

  const answered = (id: number, { result, error }: ServerLine) => {
    const asker = waiting.get(id);
    waiting.delete(id);
    if (error) asker?.reject(new Error(error.message || "Codex refused and didn't say why"));
    else asker?.resolve(result);
  };

  /** Has Codex go on without an answer, which its thread waits for until it is given one */
  const leaveUnanswered = ({ id, method }: CodexRequest) => {
    ofAgents.delete(id);
    server.write({ id, result: UNANSWERED[method] });
  };

  /** What the agent of a thread is called, and who hears of it: whoever listens to the thread it works for, or to one above that */
  const findListener = async (threadId: string): Promise<{ name?: string; listener?: ThreadListener }> => {
    const read = async (id: string) => (await request('thread/read', { threadId: id, includeTurns: false })).thread;
    const { agentNickname: name, agentRole: role, parentThreadId } = await read(threadId);
    let above = parentThreadId;
    while (above && !listeners.has(above)) above = (await read(above)).parentThreadId;
    return {
      name: (name && role ? `${name} (${role})` : name || role) || undefined,
      listener: above ? listeners.get(above) : undefined,
    };
  };

  /** Asks the user for an agent that Codex started, or leaves it without an answer where nobody listens any more */
  const askForAgent = async (asked: CodexRequest, threadId: string, files: string[]) => {
    const waits: AskedForAgent = { request: asked };
    ofAgents.set(asked.id, waits);
    const { name, listener } = await findListener(threadId);
    // It waits for no answer by now
    if (!ofAgents.has(asked.id)) return;
    if (!listener) return leaveUnanswered(asked);
    waits.listener = listener;
    listener.asked(asked, { agent: { name }, files });
  };

  const notified = (notification: CodexNotification, threadId: string) => {
    const { method, params } = notification;
    let listener = listeners.get(threadId);
    if (method === 'item/started' && params.item.type === 'fileChange') {
      const items = changing.get(threadId) ?? new Map<string, string[]>();
      changing.set(threadId, items.set(params.item.id, filesIn(params.item.changes)));
    } else if (method === 'turn/completed') changing.delete(threadId);
    else if (method === 'serverRequest/resolved') {
      listener ??= ofAgents.get(params.requestId)?.listener;
      ofAgents.delete(params.requestId);
    }
    const said = usage.read(threadId, notification);
    if (said) listeners.get(said.by)?.used(said.used);
    listener?.heard(notification);
  };

  const hear = (line: ServerLine) => {
    const { id, method, params } = line;
    if (method === undefined) {
      if (typeof id === 'number') answered(id, line);
      return;
    }
    const threadId = params?.threadId ?? '';
    if (typeof id !== 'number') {
      if (method === 'thread/closed') open.delete(threadId);
      notified({ method, params } as CodexNotification, threadId);
      return;
    }
    if (!Object.hasOwn(UNANSWERED, method)) {
      logger.warn('the app does not answer something Codex asked', { method });
      server.write({ id, error: { code: METHOD_NOT_FOUND, message: `apack does not answer ${method}` } });
      return;
    }
    const asked = { method, id, params } as CodexRequest;
    const files = ('itemId' in asked.params && changing.get(threadId)?.get(asked.params.itemId)) || [];
    const listener = listeners.get(threadId);
    if (!listener) {
      askForAgent(asked, threadId, files).catch((error: unknown) => {
        logger.warn('the user could not be asked for an agent of Codex', { method, error: errorMessage(error) });
        leaveUnanswered(asked);
      });
      return;
    }
    try {
      listener.asked(asked, { files });
    } catch (error) {
      leaveUnanswered(asked);
      throw error;
    }
  };

  void (async () => {
    await hearLines(codex, server, hear);
    const reason = describeEnd(codex, await server.gone);
    onGone();
    for (const { reject } of waiting.values()) reject(new Error(reason));
    for (const listener of listeners.values()) listener.gone(reason);
  })();

  try {
    const about = { clientInfo: { name: 'apack', version: getAppVersion() }, capabilities: { experimentalApi: true } };
    const { userAgent } = await request('initialize', about).catch(async (error: unknown) => {
      // It may have ended over what it was started with, which it is too old to know
      await assertNewEnough(codex);
      throw error;
    });
    await assertNewEnough(codex, userAgent.split(' ')[0]);
  } catch (error) {
    server.kill();
    throw error;
  }
  server.write({ method: 'initialized' });

  return {
    request,
    answer(requestId, result) {
      ofAgents.delete(requestId);
      server.write({ id: requestId, result });
    },
    listen(threadId, listener) {
      if (listeners.has(threadId)) throw new Error('This Codex session is in use in another thread');
      listeners.set(threadId, listener);
      return () => {
        listeners.delete(threadId);
        // An agent may work on after the turn it was started in, and waits for nobody then
        for (const waits of ofAgents.values()) if (waits.listener === listener) leaveUnanswered(waits.request);
      };
    },
    open,
    usage,
    close: () => void server.close(),
  };
}
