import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';

/** A pack's tsconfig.json, with what it extends */
export interface PackTsconfig {
  readonly options: ts.CompilerOptions;
  /** The files that say so: the pack's own first, then each one it extends */
  readonly files: readonly [string, ...string[]];
  /** The declaration files among those it includes, which TypeScript reads though no module imports them */
  readonly declarations: readonly string[];
}

/** What the pack's tsconfig.json says, or undefined when it has none */
export function readPackTsconfig(root: string): PackTsconfig | undefined {
  const file = path.join(root, 'tsconfig.json');
  if (!fs.existsSync(file)) return undefined;
  const source: ts.TsConfigSourceFile = ts.parseJsonText(file, fs.readFileSync(file, 'utf8'));
  const parsed = ts.parseJsonSourceFileConfigFileContent(source, ts.sys, root, undefined, file);
  const problems = ts
    .getConfigFileParsingDiagnostics(parsed)
    // 18003 says `include` matches no file, which says nothing about the options
    .filter(({ category, code }) => category === ts.DiagnosticCategory.Error && code !== 18003)
    .map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, ' '));
  if (problems.length > 0) throw new Error(`tsconfig.json could not be read: ${problems.join('; ')}`);
  return {
    options: parsed.options,
    files: [file, ...(source.extendedSourceFiles ?? [])],
    declarations: parsed.fileNames.filter((name) => /\.d\.[cm]?ts$/.test(name)),
  };
}
