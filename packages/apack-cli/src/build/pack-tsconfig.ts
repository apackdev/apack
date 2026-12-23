import * as path from 'node:path';
import ts from 'typescript';

/** The compiler options a pack's tsconfig.json sets, `extends` included, or none when it has no tsconfig */
export function readPackCompilerOptions(root: string): ts.CompilerOptions | undefined {
  const config = path.join(root, 'tsconfig.json');
  if (!ts.sys.fileExists(config)) return undefined;
  const diagnostics: ts.Diagnostic[] = [];
  const parsed = ts.getParsedCommandLineOfConfigFile(
    config,
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (diagnostic) => diagnostics.push(diagnostic) },
  );
  diagnostics.push(...(parsed?.errors ?? []));
  // 18003 says `include` matches no file, which says nothing about the options
  const errors = diagnostics.filter(({ category, code }) => category === ts.DiagnosticCategory.Error && code !== 18003);
  if (parsed && errors.length === 0) return parsed.options;
  const reasons = errors.map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, ' '));
  throw new Error(`tsconfig.json could not be read: ${reasons.join('; ') || 'TypeScript returned no configuration'}`);
}
