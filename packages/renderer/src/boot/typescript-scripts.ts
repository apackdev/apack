import type ts from 'typescript';
import { typescript } from 'monaco-editor/esm/vs/language/typescript/lib/typescriptServices.js';
import { TypeScriptWorker, type Diagnostic } from 'monaco-editor/esm/vs/language/typescript/tsWorker.js';
import { isScriptDeclaration, scriptScopePath } from '@apackdev/ui/monaco/script-paths';

/** How a script is read. It runs in Node, so it has what a worker has of the web and nothing of a page. */
const SCRIPT_OPTIONS: ts.CompilerOptions = {
  allowJs: true,
  checkJs: true,
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  allowNonTsExtensions: true,
  target: typescript.ScriptTarget.ESNext,
  module: typescript.ModuleKind.ESNext,
  moduleResolution: typescript.ModuleResolutionKind.Node10,
  // Keeps what a script declares out of its scope, whose names it may take for its own
  moduleDetection: typescript.ModuleDetectionKind.Force,
  lib: ['lib.esnext.d.ts', 'lib.webworker.d.ts'],
};

/**
 * A script's program has its text a second time, as the function it is the body of. That one is checked, since
 * TypeScript passes over a `return` outside a function and all it returns. The script itself, whose places are the
 * editor's, answers everything else.
 */
const functionPath = (script: string): string => `${script}.js`;
const HEAD = '(async function () {';
const asFunction = (text: string): string => `${HEAD}${text}\n})`;

/** What is said about a name: nothing has it, or it is a letter off from one that exists, or it can't be set or declared */
const NAME_ERRORS = new Set([2304, 2451, 2551, 2552, 2584, 2588, 18004]);

/** `found` as it is sent to the window: what is in the file `read` is in `file`, `ahead` places before where it was found */
const placed = (found: ts.Diagnostic[], read: string, file: string, ahead = 0): Diagnostic[] => {
  const place = <Found extends Diagnostic>(diagnostic: Found): Found =>
    diagnostic.file?.fileName === read ? { ...diagnostic, file: { fileName: file }, start: diagnostic.start! - ahead } : diagnostic;
  return TypeScriptWorker.clearFiles(found).map((diagnostic) => ({
    ...place(diagnostic),
    relatedInformation: diagnostic.relatedInformation?.map(place),
  }));
};

/** A member that a value doesn't have, with none that looks like it */
const NO_SUCH_MEMBER = 2339;

/**
 * Whether the author of a script is told. They are told what the grammar refuses (the codes below 2000), what is wrong
 * with a name, and which param the script doesn't take. The rest is about types, which a script doesn't write down, so
 * most of it would be about what TypeScript failed to work out, or about a service of a pack that these declarations
 * don't know.
 */
const isTold = (found: ts.Diagnostic, service: ts.LanguageService): boolean =>
  found.code < 2000 || NAME_ERRORS.has(found.code) || (found.code === NO_SUCH_MEMBER && isParam(found, service));

/** Whether what is missing was looked for in `params`: as `params.name`, or as `const { name } = params` */
function isParam({ file, start }: ts.Diagnostic, service: ts.LanguageService): boolean {
  if (!file || start === undefined) return false;
  const name = nodeAt(file, start);
  const holder = typescript.isPropertyAccessExpression(name.parent)
    ? name.parent.expression
    : typescript.findAncestor(name, typescript.isVariableDeclaration)?.initializer;
  if (!holder || !typescript.isIdentifier(holder) || holder.text !== 'params') return false;
  // Not one that the script declares itself
  const declared = service.getProgram()!.getTypeChecker().getSymbolAtLocation(holder)?.declarations ?? [];
  return declared.every((declaration) => declaration.getSourceFile() !== file);
}

/** The innermost node of `node` at a place in its file */
const nodeAt = (node: ts.Node, at: number): ts.Node =>
  typescript.forEachChild(node, (child) => (child.pos <= at && at < child.end ? nodeAt(child, at) : undefined)) ?? node;

/**
 * Monaco's TypeScript worker, with a program of its own for every script: what a script may name and how it is read are
 * its own, and no other script or file sees them. A script is a model with a scope beside it (`@apackdev/ui/monaco/scripts`).
 *
 * Every other text is a file out of a folder. The app knows neither its settings nor what it depends on, so it is told
 * only where the text doesn't parse.
 */
export class AppTypeScriptWorker extends TypeScriptWorker {
  private readonly scripts = new Map<string, ts.LanguageService>();
  /** The declarations that scripts share, read once while any script is open */
  private readonly documents = typescript.createDocumentRegistry();

  constructor(...args: ConstructorParameters<typeof TypeScriptWorker>) {
    super(...args);
    const files = this._languageService;
    // Every request the worker takes names its file first, and is answered by the program the file is in
    this._languageService = new Proxy(files, {
      get:
        (_target, method) =>
        (...request: unknown[]) => {
          const service = this.isScript(request[0]) ? this.scriptService(request[0]) : files;
          return Reflect.apply(Reflect.get(service, method), service, request);
        },
    });
  }

  private isScript(file: unknown): file is string {
    return typeof file === 'string' && scriptScopePath(file) in this._extraLibs;
  }

  private scriptService(script: string): ts.LanguageService {
    let service = this.scripts.get(script);
    if (!service) {
      const checked = functionPath(script);
      const { JS, TS } = typescript.ScriptKind;
      const host: ts.LanguageServiceHost = Object.assign(Object.create(this), {
        getCompilationSettings: () => SCRIPT_OPTIONS,
        getScriptFileNames: () => [script, checked, scriptScopePath(script)],
        getScriptKind: (file: string) => (file === script || file === checked ? JS : TS),
        getScriptVersion: (file: string) => this.getScriptVersion(file === checked ? script : file),
        _getScriptText: (file: string) => (file === checked ? asFunction(this._getScriptText(script) ?? '') : this._getScriptText(file)),
      });
      service = typescript.createLanguageService(host, this.documents);
      this.scripts.set(script, service);
    }
    return service;
  }

  override getScriptFileNames(): string[] {
    return super.getScriptFileNames().filter((name) => !this.isScript(name) && !isScriptDeclaration(name));
  }

  override async getSyntacticDiagnostics(file: string): Promise<Diagnostic[]> {
    const found = await super.getSyntacticDiagnostics(file);
    // TypeScript has JSX only in a file named for it, and the text of a diff or of a field comes with no name
    if (found.length === 0 || /\.\w+$/.test(file) || this.isScript(file)) return found;
    const named = 'text.tsx';
    const { diagnostics = [] } = typescript.transpileModule(this._getScriptText(file) ?? '', {
      fileName: named,
      reportDiagnostics: true,
      compilerOptions: { jsx: typescript.JsxEmit.Preserve, target: typescript.ScriptTarget.ESNext },
    });
    return diagnostics.length < found.length ? placed(diagnostics, named, file) : found;
  }

  override async getSemanticDiagnostics(file: string): Promise<Diagnostic[]> {
    if (!this.isScript(file)) return [];
    const checked = functionPath(file);
    const service = this.scriptService(file);
    const found = service.getSemanticDiagnostics(checked).filter((diagnostic) => isTold(diagnostic, service));
    return placed(found, checked, file, HEAD.length);
  }

  override async getSuggestionDiagnostics(file: string): Promise<Diagnostic[]> {
    if (!this.isScript(file)) return [];
    const checked = functionPath(file);
    return placed(this.scriptService(file).getSuggestionDiagnostics(checked), checked, file, HEAD.length);
  }

  override async updateExtraLibs(libs: TypeScriptWorker['_extraLibs']): Promise<void> {
    await super.updateExtraLibs(libs);
    for (const [script, service] of this.scripts) {
      if (this.isScript(script)) continue;
      service.dispose();
      this.scripts.delete(script);
    }
  }
}
