/**
 * Browser-safe `@apackdev/link` wire envelope shared by `@app/server`, `@app/renderer`, and `@apackdev/testing`.
 *
 * Carries `Message` routing metadata (`from`, `via`, `sender`, `call`, `answering`) inside `@apackdev/link`
 * frames without ever accepting `client` or settings credentials from the wire.
 */
import type { Message } from '@apackdev/sdk/events';
import type { WireOrigin } from '@apackdev/state';

export const BUS_LINK_TARGET = 'host/bus';
export const BUS_SEND_ASK = 'SEND';
export const BUS_CLAIM_ASK = 'CLAIM';
export const LINK_CLAIM_CONFLICT = 'CONFLICT';

export interface BusWireEnvelope {
  readonly event: { readonly type: string; readonly [key: string]: unknown };
  readonly from?: string;
  readonly via?: string;
  readonly sender?: string;
  readonly call?: string;
  readonly answering?: string;
}

export interface BusSendPayload extends BusWireEnvelope {
  readonly to: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Strips the host-owned `client` and builds a clean wire envelope for `Message`.
 */
export function encodeBusEnvelope(message: Pick<Message, 'event' | 'from' | 'via' | 'sender' | 'call' | 'answering'>): BusWireEnvelope {
  return {
    event: message.event,
    ...(message.from ? { from: message.from } : {}),
    ...(message.via ? { via: message.via } : {}),
    ...(message.sender ? { sender: message.sender } : {}),
    ...(message.call ? { call: message.call } : {}),
    ...(message.answering ? { answering: message.answering } : {}),
  };
}

/**
 * Builds the validated payload for `ask(BUS_LINK_TARGET, BUS_SEND_ASK, payload)`.
 */
export function encodeBusSendPayload(
  message: Pick<Message, 'to' | 'event' | 'from' | 'via' | 'sender' | 'call' | 'answering'>,
): BusSendPayload {
  return {
    to: message.to,
    ...encodeBusEnvelope(message),
  };
}

/**
 * Decodes an incoming `tell(to, payload, how)` or `ask(BUS_LINK_TARGET, BUS_SEND_ASK, payload)` payload
 * into a strict `Message` with `client` always omitted (the server stamps `client` from the authenticated session).
 *
 * Accepts either a full `BusWireEnvelope` (`{ event: { type }, ... }`) or a raw event object (`{ type, ... }`).
 */
export function decodeBusEnvelope(to: string, payload: unknown): Message | undefined {
  if (!nonEmptyString(to) || !isPlainRecord(payload)) return undefined;

  if (isPlainRecord(payload.event) && nonEmptyString(payload.event.type)) {
    const from = nonEmptyString(payload.from);
    const via = nonEmptyString(payload.via);
    const sender = nonEmptyString(payload.sender);
    const call = nonEmptyString(payload.call);
    const answering = nonEmptyString(payload.answering);
    return {
      to,
      event: payload.event as Message['event'],
      ...(from ? { from } : {}),
      ...(via ? { via } : {}),
      ...(sender ? { sender } : {}),
      ...(call ? { call } : {}),
      ...(answering ? { answering } : {}),
    };
  }

  if (nonEmptyString(payload.type)) {
    return {
      to,
      event: payload as Message['event'],
    };
  }

  return undefined;
}

/**
 * Decodes the input of `ask(BUS_LINK_TARGET, BUS_SEND_ASK, payload)` into a strict `Message`.
 */
export function decodeBusSendPayload(payload: unknown): Message | undefined {
  if (!isPlainRecord(payload)) return undefined;
  const to = nonEmptyString(payload.to);
  if (!to) return undefined;
  return decodeBusEnvelope(to, payload);
}

const messageOrigins = new WeakMap<Message, WireOrigin>();

/** Associates an ephemeral `@apackdev/link` wire `origin` correlation object with a `Message` without exposing it on the wire envelope. */
export function attachMessageOrigin(message: Message, origin: WireOrigin | undefined): void {
  if (origin !== undefined) {
    messageOrigins.set(message, origin);
  }
}

/** Reads any ephemeral `@apackdev/link` wire `origin` attached to `message`. */
export function messageOrigin(message: Message): WireOrigin | undefined {
  return messageOrigins.get(message);
}

/** Copies an attached wire `origin` when cloning a `Message` (e.g. stamping `client` on ingress). */
export function carryMessageOrigin(from: Message, to: Message): void {
  const origin = messageOrigins.get(from);
  if (origin !== undefined) messageOrigins.set(to, origin);
}

/** `@apackdev/link`'s `Sending` parameter for a message with an attached wire `origin`, else `undefined`. */
export function originSending(message: Message): { readonly origin: WireOrigin } | undefined {
  const origin = messageOrigins.get(message);
  return origin === undefined ? undefined : { origin };
}
