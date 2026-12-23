// Packs in a temporary folder, for the specs that need a pack built rather than a hand-written `dist`. A pack here is a
// folder of files with a `node_modules` that is a link.
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { PACK_TSCONFIG } from '../../src/commands/init';

/** The CLI, run from this checkout's source */
export const CLI = path.join(REPO_ROOT, 'packages', 'apack-cli', 'bin', 'apack.mjs');

const buildPackIn = async (args: string[]): Promise<void> => {
  const asked = (flag: string) => args.includes(flag);
  // Set while the build's modules load, as the command does (`commands/build.ts`), so this makes the bytes it makes
  const { NODE_ENV } = process.env;
  process.env.NODE_ENV = 'production';
  try {
    const { buildPack: build } = await import('../../src/build/build-pack');
    await build(process.cwd(), {
      dev: asked('--dev'),
      frontend: asked('--frontend'),
      release: asked('--release'),
      force: asked('--force'),
    });
  } finally {
    process.env.NODE_ENV = NODE_ENV;
  }
};

const codegenIn = async (): Promise<void> => {
  await (await import('../../src/build/codegen')).runCodegen(process.cwd());
};

/**
 * What `callCli` can run. `build` and `codegen` are the work behind `apack pack build` without the check of the
 * checkout's own packages, which the run of the suite has made.
 */
const COMMANDS = {
  init: async () => (await import('../../src/commands/init')).init,
  add: async () => (await import('../../src/commands/add')).add,
  build: async () => buildPackIn,
  codegen: async () => codegenIn,
  export: async () => (await import('../../src/commands/archive')).exportPack,
} satisfies Record<string, () => Promise<(args: string[]) => unknown>>;

let isEsbuildStarted = false;
/**
 * Starts what esbuild leaves running, of each copy of it a build uses. It has a process for the calls that wait, started in
 * the folder of the first one, and one for the rest, started in the folder it was loaded in. Both stay for as long as this
 * process does, and Windows removes no folder that a process is in, so neither may be the pack's.
 */
function startEsbuild(): void {
  if (isEsbuildStarted) return;
  isEsbuildStarted = true;
  const { resolve } = createRequire(import.meta.url);
  for (const user of [import.meta.filename, resolve('vite'), resolve('tsx/esm/api')]) {
    (createRequire(user)('esbuild') as typeof import('esbuild')).transformSync('');
  }
}

/**
 * Runs a command in this process against `dir`, answering `{ code, output }` as `runCommand` does so a call site reads
 * the same either way. For the runs that exist to *produce* something — a built pack, a scaffold — where a process of
 * its own is cost rather than coverage: esbuild, Vite and Tailwind load once for the file instead of once per build. A
 * test about an exit code, stderr or argv starts the real process (`_support/run-command.ts`).
 *
 * Two pieces of global state make this safe only for tests that run one at a time, which is every test in this suite —
 * vitest gives each file a process of its own and runs its tests in sequence:
 *
 * - the commands read `process.cwd()` rather than taking a root, so this changes directory and restores it;
 * - a command that fails calls `process.exit`, which would take the worker with it, so that is a throw reported as `code`.
 */
export async function callCli(dir: string, command: keyof typeof COMMANDS, args: string[] = []): Promise<{ code: number; output: string }> {
  const chunks: string[] = [];
  const cwd = process.cwd();
  const console_ = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  const exit = process.exit;
  const capture = (...parts: unknown[]) => {
    chunks.push(`${parts.map(String).join(' ')}\n`);
  };
  class Exited extends Error {
    readonly code: number;
    constructor(code: number) {
      super(`process.exit(${code})`);
      this.code = code;
    }
  }
  startEsbuild();
  const run = await COMMANDS[command]();
  try {
    process.chdir(dir);
    Object.assign(console, { log: capture, error: capture, warn: capture, info: capture });
    process.exit = ((code?: number) => {
      throw new Exited(code ?? 0);
    }) as typeof process.exit;
    await run(args);
    return { code: 0, output: chunks.join('') };
  } catch (err) {
    return { code: err instanceof Exited ? err.code : 1, output: `${chunks.join('')}${err instanceof Exited ? '' : String(err)}` };
  } finally {
    process.chdir(cwd);
    Object.assign(console, console_);
    process.exit = exit;
    // A build holds the thread for seconds; the runner's messages are read between two of them
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
}

/**
 * Typechecks a pack in this process, answering `{ code, output }`: the program `tsc --noEmit` would make of its
 * `tsconfig.json`, without a process and a load of the lib files per call.
 */
export async function typecheckPack(dir: string, tsconfigName = 'tsconfig.json'): Promise<{ code: number; output: string }> {
  const ts = await import('typescript');
  const configPath = path.join(dir, tsconfigName);
  const host = {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d: import('typescript').Diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(d.messageText, ' '));
    },
  };
  const config = ts.getParsedCommandLineOfConfigFile(configPath, {}, host);
  if (!config) return { code: 1, output: `could not read ${configPath}` };
  const program = ts.createProgram({ rootNames: config.fileNames, options: { ...config.options, noEmit: true } });
  const diagnostics = [
    ...config.errors,
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
    ...program.getGlobalDiagnostics(),
  ];
  const output = diagnostics
    .map((d) => {
      const where =
        d.file && d.start !== undefined
          ? `${path.relative(dir, d.file.fileName)}(${d.file.getLineAndCharacterOfPosition(d.start).line + 1})`
          : '';
      return `${where}: error TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
    })
    .join('\n');
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
  return { code: diagnostics.length > 0 ? 1 : 0, output };
}

/** Writes a tree of files under `dir`, creating directories as needed */
export function write(dir: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof content === 'string' ? content : JSON.stringify(content));
  }
}

/** A pack's package.json: the `#generated/*` subpath imports are what its generated code is reached by */
export const packageJson = (name: string) => JSON.stringify({ name, type: 'module', imports: { '#generated/*': './src/__generated__/*' } });

/** The scaffold's tsconfig unchanged, so a test pack compiles as a scaffolded one does */
export const tsconfig = JSON.stringify(PACK_TSCONFIG);

/** Writes a pack and links it to the given `node_modules`, so `apack pack build` can run in it */
export function preparePack(parent: string, name: string, files: Record<string, string>, modules: string): string {
  return packFixture({ at: path.join(parent, name), files, nodeModules: modules });
}

/** Builds a prepared pack in this process, throwing with the CLI's output when it fails */
export async function buildPack(dir: string, name = path.basename(dir)): Promise<string> {
  const build = await callCli(dir, 'build');
  if (build.code !== 0) throw new Error(`apack pack build failed in ${name}:\n${build.output}`);
  return build.output;
}

/**
 * The bare specifiers a built frontend bundle left for the host to resolve: each is one the document's import map has to
 * name, and one that is *absent* was inlined into the pack. Read with the module lexer rather than from Rollup's graph,
 * because this text is what the browser links.
 */
export async function bundleExternals(file: string): Promise<string[]> {
  const { init, parse } = await import('es-module-lexer');
  await init;
  const code = fs.readFileSync(file, 'utf-8');
  const [imports] = parse(code, file);
  return [...new Set(imports.map((i) => i.n).filter((n): n is string => n !== undefined))].sort();
}
