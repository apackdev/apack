// The Codex app server: one process, started when something of Codex's is needed first and kept for every session from
// then on. It answers what it is asked, says what the turns of its threads do, and asks for what the user has to answer.
import { getAppVersion } from '@apackdev/sdk/env';
import { createLogger } from '@apackdev/sdk/logger';
import { answerWhileWorking } from '@apackdev/sdk/progress';
import { describeEnd, hearLines, startAgent } from '../../agent-process.ts';
import { codex } from './program.ts';
import { UNANSWERED, type CodexMethods, type CodexNotification, type CodexRequest } from './protocol.ts';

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
  close(): void;
}

export interface ThreadListener {
  heard(notification: CodexNotification): void;
  asked(request: CodexRequest): void;
  /** The server is gone, and all that went on in it */
  gone(reason: string): void;
}

export interface OpenThread {
  /** What only opening it could set (`threads.ts`) */
  openedOn: string;
  /** What it runs on, as the server said */
  model?: string;
  effort?: string | null;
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
  let requests = 0;

  const request: AppServer['request'] = (method, params) => {
    const answer = new Promise<unknown>((resolve, reject) => {
      const id = ++requests;
      waiting.set(id, { resolve, reject });
      if (!server.write({ id, method, params })) reject(new Error('Codex is not running any more'));
    });
    return answerWhileWorking(answer, { work: server.work, what: 'Codex' });
  };

  const answered = (id: number, { result, error }: ServerLine) => {
    const asker = waiting.get(id);
    waiting.delete(id);
    if (error) asker?.reject(new Error(error.message || 'Codex refused, and did not say why'));
    else asker?.resolve(result);
  };

  const hear = (line: ServerLine) => {
    const { id, method, params } = line;
    if (method === undefined) {
      if (typeof id === 'number') answered(id, line);
      return;
    }
    const threadId = params?.threadId ?? '';
    const listener = listeners.get(threadId);
    /** Has Codex go on without an answer, which its thread waits for until it is given one */
    const leaveUnanswered = () => void server.write({ id, result: UNANSWERED[method as CodexRequest['method']] });
    if (typeof id !== 'number') {
      if (method === 'thread/closed') open.delete(threadId);
      listener?.heard({ method, params } as CodexNotification);
    } else if (!Object.hasOwn(UNANSWERED, method)) {
      logger.warn('the app does not answer something Codex asked', { method });
      server.write({ id, error: { code: METHOD_NOT_FOUND, message: `apack does not answer ${method}` } });
    } else if (listener) {
      try {
        listener.asked({ method, id, params } as CodexRequest);
      } catch (error) {
        leaveUnanswered();
        throw error;
      }
    } else {
      // Of a thread that has no turn of the app's: one an agent of Codex's own runs in, or whose turn has just ended
      leaveUnanswered();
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
    await request('initialize', { clientInfo: { name: 'apack', version: getAppVersion() }, capabilities: { experimentalApi: true } });
  } catch (error) {
    server.kill();
    throw error;
  }
  server.write({ method: 'initialized', params: {} });

  return {
    request,
    answer: (requestId, result) => void server.write({ id: requestId, result }),
    listen(threadId, listener) {
      if (listeners.has(threadId)) throw new Error('This Codex session has a turn going on in another thread');
      listeners.set(threadId, listener);
      return () => void listeners.delete(threadId);
    },
    open,
    close: () => void server.close(),
  };
}
