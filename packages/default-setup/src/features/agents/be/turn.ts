// A turn, whichever agent takes it, from its start to what comes after it.
//
// A thread has one at a time. The turn holds its thread (`turn-slots.ts`) from before anything of it exists to when what
// it changed has been read, and so does whatever else needs the thread's sessions to itself, such as turning them back.
// A message sent meanwhile waits in the thread, and goes next.
//
// What a turn does is written as it does it, each time in a unit of its own: a provider says it from its stream.
import { isDeepStrictEqual } from 'node:util';
import { createLogger, reportError } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { query, transact, update } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { emitFlowEvent, tell } from '#generated/events.ts';
import { isTrusted } from '#features/sourceControl/be/trust.ts';
import { chatCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import * as chat from '#features/threads/be/services/chat.ts';
import { diffOfTurn, noteWritten, startOfTurn } from './changes.ts';
import { askWindow, noteWindow } from './context-window.ts';
import { dropTurn, dropTurns, forgetDropped, type LostSession } from './cut.ts';
import { goOnWithGoal } from './goal.ts';
import { modeCalled } from './modes.ts';
import { toldAs } from './own-command.ts';
import { keepPlan, noteBranch } from './plans.ts';
import type { AgentProvider, AskedRequest, RunningTurn, TurnEnd, TurnSink } from './provider.ts';
import { providerOf } from './providers/index.ts';
import { readAttached } from './references.ts';
import { completeLeftReply, createReply, type Reply } from './reply.ts';
import {
  changeSession,
  changeTurn,
  latestTurnOf,
  queuedTurnsOf,
  removeTurns,
  sessionById,
  turnById,
  turnsIn,
  turnsLostOnQuit,
  turnsOf,
  type TurnChange,
} from './repository.ts';
import { closeRequest, putRequest, settleRequest } from './requests.ts';
import { toldBefore } from './said.ts';
import { folderOf, inputOf } from './session-input.ts';
import { placeOfWork } from './session-place.ts';
import {
  afterPlanning,
  isHeldByGoal,
  modeAfterPlanning,
  modeNow,
  movedByWorktree,
  needsWorktree,
  settingsNow,
  withSettings,
} from './session-settings.ts';
import { createSummary } from './summary.ts';
import { requestForTrust } from './trust.ts';
import { createTurnSlots } from './turn-slots.ts';
import type { AgentRequest, OpenRequest, PlanRequest, RepositoryRequest, RequestAnswer } from './types.ts';
import { stopAsides, untilStopped } from './until-stopped.ts';
import type { AgentSession, Turn } from '../entities.ts';

const logger = createLogger('agents');

/** What holds a thread, for whoever has something to tell it */
interface Hold {
  /** Has it end where it is. One the thread was taken from writes nothing more */
  stop(): void;
  /** What the user answered to something it asked, and goes on with */
  answer?(open: OpenRequest, answer: RequestAnswer): void;
  /** Has it go by what its session is set to now, and says whether it does */
  retune?(): Promise<boolean>;
  /** Settles once nothing of it runs */
  readonly over: Promise<void>;
}

/** What is done while a thread is held */
type Work = Omit<Hold, 'over'> & { run(): Promise<void> };

const slots = createTurnSlots<Hold>((hold) => hold.stop());

/**
 * Holds a thread for as long as `begin`'s work runs, which starts once what is written now is kept. `held` says whether
 * it still has the thread: once it was taken from it, nothing of the thread is its to write.
 */
export function holdThread(thread: IdOf, begin: (held: () => boolean) => Work): void {
  const claim = slots.claimTurn(thread);
  if (!claim) throw new Error(`Thread ${thread} is held already`);
  const { run, ...work } = begin(() => slots.holdsTurn(claim));
  const hold = async () => {
    // Out of the unit this is asked for in
    await undefined;
    try {
      await run();
    } finally {
      if (slots.holdsTurn(claim)) {
        slots.releaseTurn(claim);
        takeNext(thread);
      }
    }
  };
  const over = hold().catch((error: unknown) => {
    reportError({ error, title: "The agent couldn't continue", source: 'agents', entityId: thread });
  });
  slots.storeHandle(claim, { ...work, over });
}

export const isHeld = (thread: IdOf): boolean => slots.hasTurn(thread);

/** Has a thread take the turn that waits in it. One that is held takes it once it is free */
export function takeNext(thread: IdOf): void {
  const [next] = queuedTurnsOf(thread);
  if (next && !isHeld(thread)) startTurn(next.id);
}

/** Throws where something under way in a thread keeps it from what can't wait for it to be over */
export function assertFree(thread: IdOf): void {
  if (latestTurnOf(thread)?.state === 'waiting') throw new Error('The agent is waiting for your answer. Answer it or stop it first.');
  if (isHeld(thread)) throw new Error("The agent is working. Wait until it's done, or stop it first.");
}

/** Takes a thread from what holds it, which stops and writes nothing more. Settles once nothing of it runs */
export function endTurn(thread: IdOf): Promise<void> {
  const over = slots.getHandle(thread)?.over ?? Promise.resolve();
  slots.endTurn(thread);
  return over;
}

/** The app is closing, or the pack is stopping */
export function endAllTurns(): void {
  for (const hold of slots.takeAll()) hold.stop();
  stopAsides();
}

/** Starts a turn, which its thread has to be free for. One with no folder to work in asks for one first */
export function startTurn(id: IdOf): void {
  transact(() => {
    const turn = turnById(id)!;
    const its = sessionById(turn.session)!;
    const place = placeOfWork(turn.thread, its);
    const before = { ...its, ...place };
    const mode = modeCalled(providerOf(before.provider), turn.mode);
    changeSession(before.id, { ...place, ...movedByWorktree(before), ...(mode && withSettings(before, mode.settings)) });
    // It may be asked about something first, and be put in another meanwhile
    if (mode) changeTurn(id, { mode: undefined });
    const session = sessionById(before.id)!;
    const cwd = folderOf(session);
    update(turn.thread, { turn: id });
    if (turn.message) chatCommands.updateMessageState({ messageId: turn.message, updates: { status: null } });
    if (!cwd) {
      changeSession(session.id, { asksFolder: undefined });
      const { settings } = providerOf(session.provider);
      ask(turn, 'folder', { kind: 'folder', ...(settings.properties.worktree && { worktree: true }) });
      return;
    }
    if (!session.cwd) changeSession(session.id, { cwd });
    changeTurn(id, { state: 'running', startedAt: Date.now() });
    holdThread(turn.thread, (held) => takeTurn(id, held));
  });
}

/** Has a thread's turn end where it is, keeping what it did. The thread is held until nothing of it runs */
export function stopTurn(thread: IdOf): void {
  const hold = slots.getHandle(thread);
  if (hold) return hold.stop();
  // Nothing runs of one that waits for a folder, or that waited when the app was restarted
  const turn = latestTurnOf(thread);
  if (turn && turn.endedAt === undefined) settleTurn(turn, { outcome: 'stopped' });
}

/** Ends a turn of which nothing runs, keeping what it did */
export function settleTurn(turn: Turn, how: TurnEnd): void {
  transact(() => {
    completeLeftReply(turn, how);
    changeTurn(turn.id, { requests: [], ...endedAs(how) });
  });
}

const endedAs = (how: TurnEnd): TurnChange => ({
  state: how.outcome,
  delay: undefined,
  endedAt: Date.now(),
  ...(how.outcome === 'failed' && { error: how.error }),
});

/** Goes on with a turn whose request was answered. False where nothing of the turn runs any more */
export function goOnWith(thread: IdOf, open: OpenRequest, answer: RequestAnswer): boolean {
  const hold = slots.getHandle(thread);
  hold?.answer?.(open, answer);
  return hold !== undefined;
}

/**
 * Has a session's turn go by what the session is set to now, and says once it does. False where it can't, and where none is under
 * way: one goes by it as it starts
 */
export async function retune(session: IdOf): Promise<boolean> {
  const { thread } = sessionById(session)!;
  const turn = latestTurnOf(thread);
  // One that shortens the conversation asks about nothing
  if (turn?.session !== session || turn.compacts) return false;
  return (await slots.getHandle(thread)?.retune?.()) ?? false;
}

/** Takes back what waits for a thread to be free: the agent is never told it */
export function cancelQueued(turns: readonly Turn[]): void {
  transact(() => {
    for (const { message } of turns) {
      if (!message) continue;
      chatCommands.updateMessageState({ messageId: message, updates: { status: 'cancelled' } });
      update(message, { turn: null });
    }
    removeTurns(turns.map(({ id }) => id));
  });
}

/**
 * Settles what the app left behind when it was last closed, whichever way it was: nothing of it runs any more. What waits
 * for the user waits on, and is taken up in a new turn once it is answered; but not for a secret, which there is no
 * other way to tell.
 */
export function settleTurns(): void {
  transact(() => {
    cancelQueued(turnsIn('queued'));
    for (const turn of turnsLostOnQuit()) settleTurn(turn, { outcome: 'failed', error: 'apack was restarted before this was done' });
    // The user stopped it, and the app went before it had
    for (const turn of turnsIn('stopped')) if (turn.endedAt === undefined) settleTurn(turn, { outcome: 'stopped' });
  });
}

/** The turn itself: what its thread is held for */
function takeTurn(id: IdOf, held: () => boolean): Work {
  let agent: Promise<RunningTurn> | undefined;
  let reply: Reply | undefined;
  let stopping = false;
  /** Why it goes on as it was set before, as the user was last told */
  let unheeded: string | undefined;

  /** Has the agent hear something, once it is there to */
  const say = async (what: (running: RunningTurn) => void | Promise<void>) => agent?.then(what, () => {});

  const stop = () => {
    if (!held()) reply?.drop();
    if (stopping) return;
    stopping = true;
    say((running) => running.stop());
    if (held()) {
      transact(() => {
        closeRequests(id);
        changeTurn(id, { state: 'stopped' });
      });
    }
  };

  /** Leaves the turn to begin once the user has answered. What was said meanwhile asks for itself, and is told what this one was */
  const askFirst = (request: RepositoryRequest) =>
    transact(() => {
      changeTurn(id, { startedAt: undefined });
      const turn = turnById(id)!;
      if (queuedTurnsOf(turn.thread).length > 0) settleTurn(turn, { outcome: 'stopped' });
      else ask(turn, 'repository', request);
    });

  const run = async () => {
    const turn = turnById(id);
    const session = turn && sessionById(turn.session);
    // What started it was undone
    if (!turn || !session) return;
    const provider = providerOf(session.provider);
    // Where that can't be found out, the agent can't be started either, and the turn fails with why
    const untrusted = await requestForTrust(session).catch(() => undefined);
    if (!held()) return;
    // It may have been trusted while that was found out
    if (untrusted && !stopping && !isTrusted(untrusted.repository)) return askFirst(untrusted);

    /** The session as its agent last said that it begins with what that is set to */
    let begun: AgentSession | undefined;
    const plans = () => modeNow(begun ?? sessionById(session.id)!)?.plans !== undefined;
    const written = turn.compacts ? createSummary(turn, provider.name) : createReply(turn, plans);
    reply = written;
    if (!turn.compacts) emitFlowEvent('agent.turn.started', named(turn, provider.id));

    let { allowed } = turn;
    /** The session that it can't go on with, until it has begun another */
    let lost: LostSession | undefined;
    let start = turn.compacts ? undefined : startOfTurn(session.cwd!);
    /** Whether its fast mode was taken back since. It may say to the end that it is in none, also once its user chose that anew */
    let isWithoutFast = false;
    const edited: string[] = [];
    const ended = Promise.withResolvers<TurnEnd>();
    /** What a provider still has to say of a turn that lost its thread is nobody's to hear */
    const heard =
      <Said extends unknown[]>(hear: (...said: Said) => void) =>
      (...said: Said) => {
        if (held()) hear(...said);
      };

    const sink: TurnSink = {
      session: heard(({ ref, cwd }) => {
        const now = sessionById(session.id)!;
        const moved = cwd !== undefined && needsWorktree(now);
        // What is changed from here on is changed there
        if (moved && start) start = startOfTurn(cwd);
        transact(() => {
          lost?.giveUp();
          lost = undefined;
          changeSession(session.id, { ref, ...(moved && { cwd, worktreeOf: now.cwd }) });
        });
      }),
      begins: heard(() => {
        begun = sessionById(session.id)!;
        isWithoutFast = false;
      }),
      runsOn: heard(({ model, effort, fast, withoutFast }) => {
        const now = sessionById(session.id)!;
        // Once something else is chosen, this turn says nothing of what the next one runs on
        const isAsItWas = (name: string) => settingsNow(now)[name] === settingsNow(begun ?? session)[name];
        const isAsChosen = isAsItWas('model');
        const isAnother = model !== undefined && model !== now.model;
        const isRefused = withoutFast !== undefined && !isWithoutFast && isAsChosen && settingsNow(now).fast === true;
        isWithoutFast ||= isRefused;
        transact(() => {
          changeSession(session.id, {
            ...(isRefused && withSettings(now, { fast: null })),
            ...(isAnother && { model, effort: undefined, fast: undefined }),
            ...(effort !== undefined && isAsChosen && isAsItWas('effort') && { effort }),
            ...(fast !== undefined && isAsChosen && isAsItWas('fast') && { fast }),
          });
          if (!isRefused) return;
          const text = `⚠️ ${provider.name} can't use fast mode here, so it is off now. ${withoutFast}`;
          chat.sendSystemMessage({ threadId: turn.thread, text });
        });
      }),
      startsOver: heard((why) => {
        const lost = why ? "couldn't resume its session" : 'no longer has its session';
        const text = `⚠️ ${provider.name} ${lost}, so it starts a new one here and is given the conversation so far.${why ? ` ${why}` : ''}`;
        chat.sendSystemMessage({ threadId: turn.thread, text });
      }),
      turn(ref) {
        // One the thread was taken back past before it had a name is to be forgotten all the same
        const isPart = held() && !turn.compactsFrom;
        transact(() => (isPart ? changeTurn(id, { ref }) : dropTurn(session.id, ref)));
      },
      mode: heard((mode, refused) => {
        const now = sessionById(session.id)!;
        // What its goal needs it to be in stays as it is, and what it can't do for that it asks about
        if (isHeldByGoal(now)) return;
        const wanted = modeNow(now)!;
        const is = modeCalled(provider, mode)!;
        // Where it was kept from leaving the one in which it plans, its plan is to be carried out as before that was tried
        const { beforePlanning } = now;
        transact(() => changeSession(session.id, { ...withSettings(now, is.settings), ...(refused && { beforePlanning }) }));
        if (!refused) return;
        const text = `⚠️ ${provider.name} can't work in “${wanted.label}” here, so it is in “${is.label}” now.${refused.why ? ` ${refused.why}` : ''}`;
        chat.sendSystemMessage({ threadId: turn.thread, text });
      }),
      leavesPlanning: heard(() => {
        const now = sessionById(session.id)!;
        if (!isHeldByGoal(now)) {
          // Into the mode in which it asks about nothing only its user puts it, and nobody here approved its plan
          const change = modeAfterPlanning(now)?.unasked ? provider.modes[0]!.settings : afterPlanning(now);
          transact(() => changeSession(session.id, withSettings(now, change)));
        }
        void retune(session.id);
      }),
      warns: heard((warning) => {
        const text = `⚠️ ${provider.name}: ${warning}`;
        // An agent that says so once in a session may have a process of its own for each turn
        if (threadQueries.messages(turn.thread).some((message) => message.sender === 'system' && message.text === text)) return;
        chat.sendSystemMessage({ threadId: turn.thread, text });
      }),
      text: heard(written.say),
      thinking: heard(written.think),
      // What waited for an answer as the user stopped the turn, its agent may call denied. The reply finds out at its end which ones were
      tool: heard((toolId, use) => written.use(toolId, stopping && use.status === 'denied' ? { ...use, status: 'running' } : use)),
      changed: heard((paths) => {
        edited.push(...paths);
        noteWritten(sessionById(session.id)!.cwd!, paths);
      }),
      request: heard((requestId, asked) => {
        if (stopping) return;
        if (allowed && asked.kind === 'permission' && asked.tool === allowed.tool && isDeepStrictEqual(asked.input, allowed.input)) {
          const { choice } = allowed;
          allowed = undefined;
          return say((running) => running.answer(requestId, { kind: 'permission', choice }));
        }
        written.pause();
        const request = transact(() => {
          const put: AgentRequest = asked.kind === 'plan' ? planned(sessionById(session.id)!, asked) : asked;
          ask(turnById(id)!, requestId, put);
          return put;
        });
        if (request.kind !== 'plan') return;
        void noteBranch(request.artifactId, sessionById(session.id)!.cwd!);
        // The user has said something since, which goes before what it would do next
        if (queuedTurnsOf(turn.thread).length > 0) stop();
      }),
      withdrawn: heard((requestId) => {
        const now = turnById(id)!;
        const open = now.requests.find((each) => each.id === requestId);
        if (open && transact(() => settleRequest(now, open))) written.goOn();
      }),
      unasked: heard(({ server, message }) => {
        const asked = "asked for something that the chat can't ask you yet, and was told no";
        const text = `⚠️ ${server}, a server that ${provider.name} uses, ${asked}: ${message}`;
        chat.sendSystemMessage({ threadId: turn.thread, text });
      }),
      delayed: heard((by) => {
        if (by || turnById(id)!.delay) transact(() => changeTurn(id, { delay: by }));
      }),
      usage: heard(({ tokens, cost, window }) =>
        transact(() => {
          changeTurn(id, { ...(tokens && { usage: tokens }), ...(cost !== undefined && { cost }) });
          if (window) changeSession(session.id, { window });
        }),
      ),
      ended: ended.resolve,
    };

    await start;
    if (!stopping) lost = await forgetDropped(session.id, provider, held);
    if (stopping) ended.resolve({ outcome: 'stopped' });
    else {
      // That it is asked for a summary is no part of the conversation, so it is to forget that, however it ends
      if (turn.compactsFrom) transact(() => void dropTurns(turn.thread, { kept: turnsOf(turn.thread), dropped: [turn] }));
      agent = begin(turn, provider, sink, lost);
      agent.catch((error: unknown) => ended.resolve({ outcome: 'failed', error: errorMessage(error) }));
    }
    const end = await ended.promise;
    if (!held()) return;

    const how: TurnEnd = stopping ? { outcome: 'stopped' } : end;
    transact(() => closeRequests(id));
    written.end(how);
    // At once, for how full it is then is what the user did it for
    if (turn.compactsFrom) await forgetDropped(session.id, provider, held);
    // Read while the thread is still held: what the next turn changes would read as this one's
    const diff = start && (await diffOfTurn(await start, { folder: sessionById(session.id)!.cwd!, edited }));
    if (!held()) return;
    transact(() => {
      changeTurn(id, endedAs(how));
      if (diff) {
        const { artifactId } = chatCommands.createArtifact({ artifactType: 'diff', threadId: turn.thread, ...diff });
        written.linkChanges({ artifactId, label: diff.content.summary });
      }
      if (how.outcome === 'done' && !turn.compacts) goOnWithGoal(turnById(id)!);
    });
    if (!turn.compacts) emitFlowEvent('agent.turn.ended', { ...named(turn, provider.id), ...how });
    tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });
    if (how.outcome === 'done') void readWindowOf(session.id, provider);
  };

  return {
    stop,
    answer(open, answer) {
      if (transact(() => settleRequest(turnById(id)!, open, answer))) reply?.goOn();
      say((running) => running.answer(open.id, answer));
    },
    async retune() {
      try {
        await say((running) => running.retune());
        return true;
      } catch (error) {
        if (stopping || !held()) return false;
        const turn = turnById(id)!;
        const { id: agent, name } = providerOf(sessionById(turn.session)!.provider);
        logger.warn('a turn under way goes by what was set before', { agent, error: errorMessage(error) });
        const text = `⚠️ ${name} goes on in this turn as it was set before: ${errorMessage(error)}`;
        if (text !== unheeded) chat.sendSystemMessage({ threadId: turn.thread, text });
        unheeded = text;
        return false;
      }
    },
    run: () =>
      run().catch((error: unknown) => {
        // No agent's doing, and still no reason to have the thread wait for ever, or to leave the user without a word
        if (held()) settleTurn(turnById(id)!, { outcome: 'failed', error: errorMessage(error) });
        throw error;
      }),
  };
}

/** Tells the agent what the turn is told, in the session it has of the thread: a new one where that is lost */
async function begin(turn: Turn, provider: AgentProvider, sink: TurnSink, lost?: LostSession): Promise<RunningTurn> {
  const session = { ...sessionById(turn.session)!, ...(lost && { ref: undefined }) };
  const { ref } = session;
  const at = await inputOf(session);
  if (turn.compacts && !turn.compactsFrom) {
    if (ref === undefined) throw new Error(lost?.why ?? `Nothing to compact: ${provider.name} has no session in this thread`);
    return provider.compact({ ...at, ref, words: turn.text }, sink);
  }
  const message = turn.message && query.ids(turn.message).ofType('Message').first(['text', 'references']);
  const attached = readAttached(message ? message.references : undefined);
  const words = turn.text ?? (message ? message.text : '');
  const composed = turn.composed === true || turn.text !== undefined;
  return provider.start(
    {
      ...at,
      // To sum up changes nothing, whatever mode the thread is in. In one that plans its agent would end with a plan in its place
      ...(turn.compactsFrom && { settings: () => ({ ...at.settings(), ...provider.modes[0]!.settings }) }),
      ref,
      ...toldBefore(turn, session),
      // What nobody typed has no signs of an editor in it, and is told as it stands
      text: composed ? words : toldAs(words),
      composed,
      ...(attached.text && { attached: attached.text }),
      images: attached.images,
      files: attached.files,
    },
    sink,
  );
}

/** A plan as the user is asked about it, once it is kept */
function planned(session: AgentSession, asked: Extract<AskedRequest, { kind: 'plan' }>): PlanRequest {
  const mode = modeAfterPlanning(session)?.id;
  return { ...asked, ...(mode && { mode }), artifactId: keepPlan(session.thread, asked.plan) };
}

/** Asks the user something a turn waits for */
function ask(turn: Turn, requestId: string, request: AgentRequest): void {
  changeTurn(turn.id, { state: 'waiting', requests: [...turn.requests, putRequest(turn, requestId, request)] });
  emitFlowEvent('agent.turn.asked', { ...named(turn, sessionById(turn.session)!.provider), request: request.kind });
}

/** A turn as the flows are told of it */
const named = ({ id, thread }: Turn, agent: string) => ({ threadId: thread, turnId: id, agent });

/** Closes what a turn still asks: nobody waits for the answer any more */
function closeRequests(id: IdOf): void {
  const { requests } = turnById(id)!;
  if (requests.length === 0) return;
  for (const open of requests) closeRequest(open);
  changeTurn(id, { requests: [] });
}

/** Has it noted how full the session is by now */
async function readWindowOf(id: IdOf, provider: AgentProvider): Promise<void> {
  try {
    await askWindow(id, provider, untilStopped(), (window) => noteWindow(id, window));
  } catch (error) {
    logger.debug('how full a session is could not be read', { error: errorMessage(error) });
  }
}
