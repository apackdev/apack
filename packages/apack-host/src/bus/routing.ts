// Where a message goes: an event to the system it names, an ask to the feature's command of that name (`./commands.ts`) or
// else to its running system, and a send to a surface out to the windows, once it is known that the surface declares its
// event. What nothing takes is reported, each distinct one once. It keeps no line and starts nothing: the bus says which
// systems run and when a message is handled.
import type { Port } from '@apackdev/state';
import { _serveClient, senderSuffix, SURFACE_EVENT_TYPES, type Message } from '@apackdev/sdk/events';
import { SYSTEM_EVENT_TYPES } from '@apackdev/sdk/framework';
import { reportError } from '@apackdev/sdk/logger';
import { isPlainObject } from '@apackdev/sdk/utils/pure';
import type { PackRegistry } from '../packs/registry.ts';
import { HOST } from '../refs.ts';
import type { BusAsk, DataChangedElsewhereEvent, DataReplacedEvent, PackChangedEvent } from './bus.ts';
import { findCommand, type CommandRunner } from './commands.ts';

/** What a message addressed to `host/bus` reports: a fact about the app every running system hears */
export type BusFact = PackChangedEvent | DataReplacedEvent | DataChangedElsewhereEvent;

export interface RouterOptions {
  readonly registry: Pick<PackRegistry, 'getSurfaceEventValidationMap' | 'getEventValidationMap' | 'askKinds' | 'getPackRegistration'>;
  readonly commands: Pick<CommandRunner, 'run'>;
  readonly systems: {
    /** Whether a system is running under `ref` */
    isRunning(ref: string): boolean;
    tell(ref: string, event: Message['event'], client?: string): void;
    readonly ask: Port['ask'];
  };
  /** Delivers a checked message to the clients */
  onOutgoing(message: Message, client?: string): void;
  /** A fact addressed to `host/bus`, for every running system to hear */
  onFact(fact: BusFact): void;
}

export interface Router {
  /** Tells the system a message names its event */
  tell(message: Message, client?: string): void;
  /** Sends a message to a surface when the surface declares its event */
  sendToSurface(message: Message, client?: string): void;
  /** Starts what answers an ask; what it returns is called when whoever asked has left */
  ask(request: BusAsk): () => void;
}

export function createRouter({ registry, commands, systems, onOutgoing, onFact }: RouterOptions): Router {
  /** What was already reported: a surface that shows the log would otherwise be sent, and drop, a report of each drop */
  const reported = new Set<string>();

  function report(operation: 'broadcast' | 'tell', message: Message, text: string): void {
    const pair = `${operation}/${message.to}/${message.event.type}/${message.by}`;
    if (reported.has(pair)) return;
    reported.add(pair);
    reportError({ source: 'bus', operation, severity: 'diagnostic', error: new Error(text) });
  }

  function sendToSurface(message: Message, client?: string): void {
    const {
      to,
      event: { type },
    } = message;
    const accepted = registry.getSurfaceEventValidationMap().get(to);
    if (accepted?.has('*') || accepted?.has(type)) {
      onOutgoing(message, client);
      return;
    }
    const sent = `Dropped "${type}" sent${senderSuffix(message)}`;
    if (accepted) {
      report(
        'broadcast',
        message,
        `${sent} to the "${to}" surface, which declares no such event. A surface receives what its own pack's systems declare they emit: add it to that system's outgoing events, or send an event the surface handles.`,
      );
    } else if (!(SURFACE_EVENT_TYPES as readonly string[]).includes(type)) {
      report(
        'broadcast',
        message,
        `${sent} to "${to}", which no registered pack declares as a surface that receives events. Check the id, or give the surface's own pack a system that declares what it sends there.`,
      );
    }
  }

  function tellBus(message: Message): void {
    const { type, packId } = message.event;
    if (type === 'PACK_CHANGED' && typeof packId === 'string') onFact({ type, packId });
    else if (type === 'DATA_REPLACED' || type === 'DATA_CHANGED_ELSEWHERE') onFact({ type });
    else
      report(
        'tell',
        message,
        `Refused incoming event "${type}"${senderSuffix(message)} addressed to "${HOST.bus}": not an allowed bus event.`,
      );
  }

  function tell(message: Message, client?: string): void {
    const { to, event } = message;
    const { type } = event;
    if (to === HOST.bus) {
      tellBus(message);
      return;
    }
    const sender = senderSuffix(message);
    if (isAsked(registry, to, type)) {
      report('tell', message, toldAnAsk(message));
      return;
    }
    const everySystemMay = (SYSTEM_EVENT_TYPES as readonly string[]).includes(type);
    if (!systems.isRunning(to)) {
      if (!everySystemMay) console.warn(`[bus] system "${to}" not found (may be reloading), dropping event "${type}"${sender}`);
      return;
    }
    const accepted = registry.getEventValidationMap().get(to);
    if (accepted && !everySystemMay && !accepted.has('*') && !accepted.has(type)) {
      report(
        'tell',
        message,
        `Sent "${type}"${sender} to the "${to}" system, which declares no such event — it will be ignored. A system receives what its contract's incoming events declare: add it there, or send an event the system handles.`,
      );
    }
    systems.tell(to, event, client);
  }

  function ask({ to, name, args, client, onProgress, onDone }: BusAsk): () => void {
    const command = findCommand(registry, to, name);
    if (command) {
      const given = isPlainObject(args) ? args : {};
      return _serveClient(client, () => commands.run({ ref: to, name, command, args: given, client, onProgress, onDone }));
    }
    const running = systems.isRunning(to);
    if (running && registry.askKinds(to, name)) {
      return _serveClient(client, () =>
        systems.ask(
          to,
          name,
          args,
          (update) => onProgress(update),
          (outcome) => onDone(outcome),
        ),
      );
    }
    const message = running ? `System "${to}" does not declare ask "${name}"` : `"${to}" isn't running, so it can't answer "${name}"`;
    onDone({ ok: false, failure: { kind: 'unavailable', message } });
    return () => {};
  }

  return { tell, sendToSurface, ask };
}

/** What is said of telling a feature something that it is asked for */
export const toldAnAsk = (message: Message): string =>
  `Told "${message.event.type}"${senderSuffix(message)} to "${message.to}", which does that when it is asked: nothing ran. Ask it (\`ask\`).`;

/** Whether `name` is something a feature is asked for: one of its commands, or an ask that its system answers */
export const isAsked = (registry: Pick<PackRegistry, 'askKinds' | 'getPackRegistration'>, ref: string, name: string): boolean =>
  findCommand(registry, ref, name) !== undefined || registry.askKinds(ref, name) !== undefined;
