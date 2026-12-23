/**
 * The user's own `claude` binary, run as a subprocess and spoken to over its stream-json protocol.
 *
 *   const conversation = await claudeCode.query({ cwd, prompt: 'hi' });
 *   for await (const event of conversation.events) console.log(event.type);
 *   const result = await conversation.result;
 *
 * Nothing here knows a working directory: a caller gives `query()` its `cwd`, and each command that needs one.
 */

import { query } from './query.ts';
import { execOnce } from './runner.ts';
import * as sessions from './sessions.ts';
import * as auth from './auth.ts';
import * as system from './system.ts';

export type { QueryHandle } from './query.ts';
export type { QueryOptions } from './types.ts';
export type { AuthStatus } from './auth.ts';
export type { SessionInfo, SessionListOptions, SessionTranscriptEntry, SessionViewOptions } from './sessions.ts';

export const claudeCode = { query, sessions, auth, system, exec: execOnce };
