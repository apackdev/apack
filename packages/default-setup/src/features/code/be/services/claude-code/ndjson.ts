/**
 * NDJSON framing for the Claude Code stream-json protocol.
 *
 * The CLI writes one JSON value per line on stdout and expects the same on
 * stdin. Unicode line separators (U+2028, U+2029) are escaped to keep the
 * framing byte-safe even when JSON payloads contain them.
 *
 * Design notes:
 * - `decodeNdjson` is a pure async generator over a Readable — no hidden
 *   state outside the generator frame. A buffer limit guards against
 *   runaway input; exceeding it yields an `{ok:false}` entry and ends
 *   the generator.
 * - Parse errors on a single line are *emitted*, not thrown, so a malformed
 *   line never tears down the whole stream. Callers decide whether to log,
 *   surface, or abort.
 * - `encodeNdjsonLine` is the inverse: one value → one safely-encoded line.
 */

import type { Readable } from 'stream';

/** Result of parsing a single NDJSON line. */
export type DecodedLine = { ok: true; value: unknown } | { ok: false; raw: string; error: Error };

/**
 * Split a Readable byte stream on `\n` and JSON.parse each non-empty line.
 *
 * Handles partial lines across chunks by carrying a buffer. Malformed lines yield
 * `{ok:false}` entries rather than throw. A stream closed before its end has said all
 * there is to read of it, and ends here too.
 */
const MAX_BUFFER_LENGTH = 10 * 1024 * 1024; // ~10 M code units

export async function* decodeNdjson(stream: Readable): AsyncGenerator<DecodedLine> {
  let buffer = '';
  stream.setEncoding('utf8');

  for await (const chunk of untilClosed(stream)) {
    buffer += chunk;
    if (buffer.length > MAX_BUFFER_LENGTH) {
      yield {
        ok: false as const,
        raw: buffer,
        error: new Error(`NDJSON buffer exceeded ${MAX_BUFFER_LENGTH} chars — possible framing error`),
      };
      return;
    }
    let nl = buffer.indexOf('\n');
    while (nl !== -1) {
      const line = buffer.slice(0, nl).replace(/\r$/, '');
      buffer = buffer.slice(nl + 1);
      if (line.length > 0) yield parseLine(line);
      nl = buffer.indexOf('\n');
    }
  }

  // Flush any trailing partial line the process produced before exiting.
  const tail = buffer.trim();
  if (tail.length > 0) yield parseLine(tail);
}

async function* untilClosed(stream: Readable): AsyncGenerator<string> {
  try {
    yield* stream as AsyncIterable<string>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
  }
}

function parseLine(line: string): DecodedLine {
  try {
    return { ok: true, value: JSON.parse(line) };
  } catch (err) {
    return { ok: false, raw: line, error: err as Error };
  }
}

/**
 * Encode a value as a single NDJSON line with U+2028/U+2029 escaped.
 *
 * The CLI's own stream writer does the same (see
 * `src/cli/ndjsonSafeStringify.ts` in the leaked source). Without the
 * escape, a content string containing a line separator would be valid JSON
 * but break NDJSON framing for naive readers.
 */
export function encodeNdjsonLine(value: unknown): string {
  const json = JSON.stringify(value);
  const safe = json.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return safe + '\n';
}
