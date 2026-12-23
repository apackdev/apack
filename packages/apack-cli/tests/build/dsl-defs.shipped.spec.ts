// What the app's code editors know of the names a script may use. An editor has no node_modules, so a name whose type is
// from a package its definitions leave an import has none: nothing is offered after it, and nothing says so.
import { isBuiltin } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { readPackBuild } from '@apackdev/host/packs';

const { snapshot } = readPackBuild(fileURLToPath(new URL('../../../default-setup/dist', import.meta.url)));
const scripts = Object.entries(snapshot.manifest.extensions?.dsl ?? {}).filter(([, { targets }]) => targets.includes('monaco'));

it.each(scripts)('every name a script of the DSL `%s` may use has a type', (type, { globals = {} }) => {
  const files = new Map([
    ['/definitions.d.ts', snapshot.dslDefinitions![type]!],
    [
      '/scope.ts',
      [
        `import * as _dsl from '@app/defs/${type}';`,
        ...Object.entries(globals).map(([name, given]) => `declare const ${name}: ${given};`),
      ].join('\n'),
    ],
  ]);
  const host = ts.createCompilerHost({});
  const program = ts.createProgram({
    rootNames: [...files.keys()],
    options: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, types: [] },
    host: {
      ...host,
      getCurrentDirectory: () => '/',
      fileExists: (file) => files.has(file),
      readFile: (file) => files.get(file) ?? host.readFile(file),
      getSourceFile: (file, target) =>
        files.has(file) ? ts.createSourceFile(file, files.get(file)!, target, true) : host.getSourceFile(file, target),
    },
  });
  const checker = program.getTypeChecker();
  const untyped = program
    .getSourceFile('/scope.ts')!
    .statements.filter(ts.isVariableStatement)
    .map(({ declarationList }) => declarationList.declarations[0]!)
    .filter((declaration) => checker.getTypeAtLocation(declaration).flags & ts.TypeFlags.Any)
    .map((declaration) => declaration.name.getText());
  expect(Object.keys(globals)).not.toEqual([]);
  expect(untyped).toEqual([]);

  // Types a script has no use for are all that may be missing further in: those of Node's own modules
  const imported = ts.preProcessFile(snapshot.dslDefinitions![type]!).importedFiles.map(({ fileName }) => fileName);
  expect(imported.filter((name) => !name.startsWith('@app/defs/') && !isBuiltin(name))).toEqual([]);
});
