// A path in a definition is relative to the file that wrote it, and only a build needs to know which file that is. It
// answers here while it reads a pack's definition; everywhere else a definition has no file, and nothing asks for one.

/** A module or folder, by its path from the file that names it. A definition names what it must not load */
export type FilePath = `./${string}` | `../${string}`;

/** Shared by name, since a pack's bundle and the build that reads it have an SDK each */
const DEFINITION_FILE = Symbol.for('@apackdev/sdk/definition-file');
type WithDefinitionFile = { [DEFINITION_FILE]?: () => string | undefined };

/** The file that is calling a `define…` function, when a build is reading it */
export const definitionFile = (): string | undefined => (globalThis as WithDefinitionFile)[DEFINITION_FILE]?.();

/** @internal Runs `read` with `answer` saying which file calls each `define…` function */
export function _withDefinitionFiles<T>(answer: () => string | undefined, read: () => T): T {
  const scope = globalThis as WithDefinitionFile;
  scope[DEFINITION_FILE] = answer;
  try {
    return read();
  } finally {
    delete scope[DEFINITION_FILE];
  }
}
