// What a client tells the backend's systems: checked against the registered packs, logged by type and target, and put on the
// root events, where the bus hears it.
import { _rootEvents } from '@apackdev/sdk/runtime';
import { createLogger } from '@apackdev/sdk/logger';
import type { PackRegistry } from '../packs/registry.ts';
import { senderSuffix, type Message } from '@apackdev/sdk/events';
import { isAsked, toldAnAsk } from './routing.ts';

const logger = createLogger('app-events');

/** A client told a system something it doesn't take */
export class UnknownClientEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnknownClientEventError';
  }
}

/**
 * Has the system a client's message names told its event, as told on `client`'s connection. Throws `UnknownClientEventError`
 * for one that no registered system accepts (`getEventValidationMap()`; a `*` entry accepts any type).
 */
export function receiveClientEvent(
  registry: Pick<PackRegistry, 'getEventValidationMap' | 'askKinds' | 'getPackRegistration'>,
  message: Message,
  client?: string,
): void {
  const { to, event, by } = message;
  const sender = by ? ` sent${senderSuffix(message)}` : '';
  if (isAsked(registry, to, event.type)) throw new UnknownClientEventError(toldAnAsk(message));
  const accepted = registry.getEventValidationMap().get(to);
  if (!accepted) throw new UnknownClientEventError(`Unknown system: "${to}"${sender}`);
  if (!accepted.has('*') && !accepted.has(event.type)) {
    throw new UnknownClientEventError(`Unknown event "${event.type}" for system "${to}"${sender}`);
  }

  // The type, the target and who sent it — never the payload. `terminal.TERMINAL_INPUT` carries a keystroke,
  // so a payload here is every password typed at a `sudo` or `ssh` prompt written to `main.log` and
  // `main.jsonl`, which outlive the session and get attached to bug reports. A payload worth reading is worth
  // reading at the handler, where what it holds is known; a per-type allow-list at this seam is the deny-list
  // that rotted into this. Not even behind the debug gate: debug is what gets turned on when a terminal
  // misbehaves, which is exactly when keystrokes would be captured.
  logger.info(`→ Incoming: "${event.type}"`, { to, ...(by && { by }) });
  _rootEvents().emitSystemSend(message, client);
}
