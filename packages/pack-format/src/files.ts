/** Bytes in memory that nobody else writes to, which is what the web's own functions take */
export type Bytes = Uint8Array<ArrayBuffer>;

/**
 * The files of a build, wherever they lie: in a folder, or in an archive that was unpacked in memory. Each is read once, by
 * whoever has them, so what is checked and what is believed are the same bytes.
 */
export interface BuildFiles {
  /** The sha256 of every one, by its path in the pack */
  readonly hashes: ReadonlyMap<string, string>;
  /** What is in one of those that say something of the pack (`DESCRIBES_THE_PACK`) */
  readonly read: (file: string) => Uint8Array | undefined;
}

/** What `file` of the build says. Throws, naming it, where it isn't there or is no JSON */
export function jsonIn({ read }: BuildFiles, file: string): unknown {
  const bytes = read(file);
  if (!bytes) throw new Error(`Its ${file} is missing: build the pack again with "apack pack build"`);
  try {
    return JSON.parse(textOf(bytes));
  } catch (error) {
    throw new Error(`Its ${file} isn't JSON: ${(error as Error).message}`);
  }
}

/** The text in `bytes`. Throws for what isn't UTF-8, which no build writes */
export const textOf = (bytes: Uint8Array): string => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
