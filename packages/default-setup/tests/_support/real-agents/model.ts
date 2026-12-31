// The stand-in for a model that both real programs talk to in a recording: a server on this machine, which speaks to each as
// its maker's does and does what the script in a message says (`play.ts`). It is the way out for them as well: whatever else
// they try to reach is noted, and refused.
import { EventEmitter, once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { anthropic } from './anthropic.ts';
import { openai } from './openai.ts';
import { playNext, type Act, type Conversation, type Playing, type Round, type Tools } from './play.ts';

/** A piece of a streamed answer */
export interface ModelEvent {
  type: string;
  [field: string]: unknown;
}

/** What it says or has done, once what comes before that is over */
export type SpokenAct = Extract<Act, { says: string } | { thinks: string } | { uses: string }>;

/** What an answer is asked for on: which model, and as far as it is said how much that is to think and how fast it is to be */
export interface AskedOn {
  model: string;
  effort?: string;
  speed?: string;
}

/** How a kind of program asks its model, and is answered */
export interface Protocol<Request> {
  /** What a request holds, and the tools it offers; or what is said to one that is about no script at all */
  read(request: Request, sent: string): { at: Conversation; tools: Tools } | { says: string };
  on(request: Request): AskedOn;
  /** An answer, as its acts come */
  write(acts: AsyncIterable<SpokenAct>, to: { request: Request; isFull: boolean; id: string }): AsyncIterable<ModelEvent>;
  /** What comes with a status in the place of an answer */
  refusal(why: string): object;
}

export interface StandInModel {
  url: string;
  /** Lets every `wait <name>` step go on, those there are and those to come */
  release(name: string): void;
  /** Has the ones to come wait again */
  hold(name: string): void;
  /** What it says to whatever is no script */
  answerWith(answer: string): void;
  /** Has it refuse to answer that, with why */
  refuseWith(why: string): void;
  close(): void;
}

/**
 * Starts one for programs that work in `folder`. It notes what it does and on what, and what it is asked for that it has not,
 * and nothing of what a program tells its model
 */
export async function startModel(folder: string, note: (entry: object) => void): Promise<StandInModel> {
  const protocols = new Map<string, Protocol<never>>([
    ['/v1/messages', anthropic(folder)],
    ['/v1/responses', openai(folder)],
  ]);
  const released = new Set<string>();
  const releases = new EventEmitter();
  const refused = new Set<string>();
  const begun: string[] = [];
  let answer: Playing['answer'];
  let answers = 0;

  const say = (response: ServerResponse, status: number, body: object) =>
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));

  async function take(request: IncomingMessage, response: ServerResponse) {
    // What goes through a proxy names the whole address
    const { origin, pathname } = new URL(request.url!, url);
    if (origin !== url) {
      note({ reached: origin });
      return void response.writeHead(403).end();
    }
    const sent = await text(request);
    if (pathname === '/v1/messages/count_tokens') return void say(response, 200, { input_tokens: Math.ceil(sent.length / 4) });
    const protocol = protocols.get(pathname);
    if (!protocol || request.method !== 'POST') {
      note({ askedFor: `${request.method} ${pathname}` });
      return void response.writeHead(404).end();
    }
    const asked = JSON.parse(sent) as never;
    let round: Round;
    try {
      const read = protocol.read(asked, sent);
      const hasRefused = (what: string) => refused.has(what) || !refused.add(what);
      const numberOf = (beginning: string) => begun.indexOf(beginning) + 1 || begun.push(beginning);
      round = 'says' in read ? { acts: [read], isFull: false } : playNext(read.at, { tools: read.tools, answer, hasRefused, numberOf });
    } catch (error) {
      // Said as a refusal that is not asked again, so that the case ends with why
      round = { acts: [{ refuses: 400, why: errorMessage(error) }], isFull: false };
    }
    note({ does: round.acts, on: protocol.on(asked) });

    const [first] = round.acts;
    if (first && 'refuses' in first) {
      if (first.refuses === undefined) response.destroy();
      else say(response, first.refuses, protocol.refusal(first.why));
      return;
    }
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }).flushHeaders();
    const id = String(++answers);
    for await (const event of protocol.write(spoken(round.acts, response), { request: asked, isFull: round.isFull, id }))
      response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    response.end();
  }

  /** The acts that something is said for, each once what it has to wait for is there. None are left once nobody listens any more */
  async function* spoken(acts: Act[], response: ServerResponse): AsyncGenerator<SpokenAct> {
    const gone = new AbortController();
    response.once('close', () => gone.abort());
    for (const act of acts) {
      if ('waits' in act && !released.has(act.waits)) await once(releases, act.waits, gone).catch(() => {});
      if (gone.signal.aborted) return;
      if ('says' in act || 'thinks' in act || 'uses' in act) yield act;
    }
  }

  const server = createServer((request, response) => {
    take(request, response).catch((error) => {
      note({ failed: errorMessage(error) });
      response.destroy();
    });
  });
  server.on('connect', ({ url: host }, socket) => {
    note({ reached: host });
    // Whoever asked may be gone before it is told
    socket.on('error', () => {});
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    release(name) {
      released.add(name);
      releases.emit(name);
    },
    hold: (name) => released.delete(name),
    answerWith: (says) => {
      answer = { says };
    },
    refuseWith: (why) => {
      answer = { refuses: 400, why };
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
