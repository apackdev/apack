import { _rootEvents } from '../runtime/root-events.ts';
// Import directly — not from '../utils' barrel which pulls in Node-only modules (fs, child_process)
import { randomId } from '../utils/random-id.ts';
import { RepositoryError, RepositoryErrorCode } from '../repositories/repository-error.ts';
import { isError } from '../utils/is-error.ts';
import { redactSecretText } from '../utils/redact.ts';
import { errorMessage } from '../utils/shared.ts';

/** How loudly a system error is shown: an error page, a toast, or neither */
export type SystemErrorSeverity = 'diagnostic' | 'error' | 'fatal';

export interface ReportErrorInput {
  error: unknown;
  /** What reported it: a system, a surface or a script (`notes`, `action:Summarise`) */
  source?: string;
  title?: string;
  /**
   * The verb that was attempted: `setPackEnabled`, `broadcast`, `tell`. A reader filters on it
   * to pick out one kind of report from a list of them, so it names **one** fact and keeps naming it —
   * `undeclared-incoming.spec.ts` separates the bus's inward reports from its outward ones this way, and the
   * E2E fixture collects the outward ones to fail a test on a dropped send.
   *
   * That is why `answering` below is its own field and not a third value here. Folding it in was tried on
   * 2026-10-07 and shipped a regression: the fixture's filter went on naming one value while the bus started
   * sending two, so dropped answers stopped failing any Playwright test and nothing noticed.
   */
  operation?: string;
  /**
   * That the thing being reported was an **answer** rather than something a person asked for, from
   * `Message.answering`. A separate axis from `operation`, which says which verb: a report can be an outward
   * send *and* an answer, and a reader filtering for either must not lose the other.
   *
   * `true` or absent, never `false`, like the envelope field it comes from.
   */
  answering?: true;
  entityId?: string;
  /**
   * How loudly the app shows it. `fatal` replaces the window with an error page, `error` raises a
   * toast, and `diagnostic` does neither: it is logged and recorded like the others, and reaches the
   * app's log and `takeSystemErrors()` the same way, but it does not interrupt.
   *
   * `diagnostic` is for a report whose reader is whoever is building the app or a pack — a send to a
   * surface nobody declares, say. The person using the app cannot act on it, and a toast reading
   * "Something went wrong" over a correct action of theirs costs more than it tells anyone.
   */
  severity?: SystemErrorSeverity;
  /** Shown to the user instead of the error's own message */
  userMessage?: string;
}

/** What the app shows for a system error: sent to the `host/application` surface */
export type SystemErrorEvent = {
  type: 'SYSTEM_ERROR';
  errorId: string;
  message: string;
  title?: string;
  source?: string;
  operation?: string;
  /** That this reports an answer rather than a command — a separate axis from `operation`, which says the verb */
  answering?: true;
  entityId?: string;
  severity: SystemErrorSeverity;
  stack?: string;
  timestamp: number;
};

/** The error's name, message and stack, with key-shaped strings redacted (provider errors can quote the key) */
function normalizeError(error: unknown): { message: string; stack?: string; name?: string } {
  if (isError(error)) {
    return {
      name: error.name,
      message: redactSecretText(errorMessage(error) || error.toString()),
      stack: error.stack && redactSecretText(error.stack),
    };
  }
  if (typeof error === 'string') return { message: redactSecretText(error) };
  try {
    return { message: redactSecretText(JSON.stringify(error)) };
  } catch {
    return { message: redactSecretText(String(error)) };
  }
}

function userSafeMessage(error: unknown, fallback: string): string {
  if (error instanceof RepositoryError && error.code === RepositoryErrorCode.NOT_FOUND) return 'That item no longer exists.';
  return fallback;
}

/** Reports an error: logs it, and sends it to the app, which shows it to the user */
export function reportError(input: ReportErrorInput): void {
  const normalized = normalizeError(input.error);
  const message = input.userMessage ?? userSafeMessage(input.error, normalized.message);
  const severity = input.severity ?? 'error';
  const event: SystemErrorEvent = {
    type: 'SYSTEM_ERROR',
    errorId: randomId({ prefix: 'err_', counterSafe: true }),
    title: input.title,
    message,
    source: input.source,
    operation: input.operation,
    answering: input.answering,
    entityId: input.entityId,
    severity,
    stack: normalized.stack,
    timestamp: Date.now(),
  };
  _rootEvents.emitLog({
    level: 'error',
    source: input.source ?? 'system',
    message,
    stack: normalized.stack,
    meta: {
      errorId: event.errorId,
      operation: input.operation,
      ...(input.answering ? { answering: input.answering } : {}),
      entityId: input.entityId,
      severity,
      error: normalized,
    },
  });
  // `via`, not `from`: a report is sent on behalf of whoever called `reportError`, and that is a source
  // (`'bus'`, `'action:Summarise'`) rather than a pack — the one thing this function is never told.
  _rootEvents.emitOutgoing({ to: 'host/application', event, via: input.source ?? 'system' });
}
