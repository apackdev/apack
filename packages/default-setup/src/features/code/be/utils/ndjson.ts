// One JSON value a line (NDJSON): how the agents' programs talk, how they keep their sessions, and what ripgrep writes.
import type { Readable } from 'node:stream';

export type DecodedLine = { ok: true; value: unknown } | { ok: false; raw: string; error: Error };

/** More than the largest message a model takes (32 MB), which an agent says back on a line of its own */
const MAX_LINE_LENGTH = 64 * 1024 * 1024;

/**
 * The values of a stream, a line each. A line that is no JSON is given as such, and those after it are read all the
 * same; one with no end is given up on, and the stream with it. A stream closed before its end has said all there is to
 * read of it, and ends here too.
 */
export async function* decodeNdjson(stream: Readable): AsyncGenerator<DecodedLine> {
  stream.setEncoding('utf8');
  /** The start of a line whose end has not come */
  let rest = '';
  for await (const chunk of untilClosed(stream)) {
    const lines = chunk.split('\n');
    lines[0] = rest + lines[0];
    rest = lines.pop()!;
    for (const line of lines) if (line.trim()) yield parseLine(line);
    if (rest.length > MAX_LINE_LENGTH) {
      yield { ok: false, raw: rest, error: new Error(`A line is longer than ${MAX_LINE_LENGTH} characters`) };
      return;
    }
  }
  if (rest.trim()) yield parseLine(rest);
}

async function* untilClosed(stream: Readable): AsyncGenerator<string> {
  try {
    yield* stream as AsyncIterable<string>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
  }
}

export function parseLine(line: string): DecodedLine {
  try {
    return { ok: true, value: JSON.parse(line) };
  } catch (error) {
    return { ok: false, raw: line, error: error as Error };
  }
}

/** A value as a line. The separators U+2028 and U+2029 are escaped, for a reader that takes them for the end of one */
export function encodeNdjsonLine(value: unknown): string {
  return `${JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')}\n`;
}
