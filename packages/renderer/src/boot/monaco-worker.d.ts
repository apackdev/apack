// The parts of Monaco's TypeScript worker that this window's own is made of. Monaco ships no types for them.
declare module 'monaco-editor/esm/vs/language/typescript/tsWorker.js' {
  import type typescript from 'typescript';
  import type { worker } from 'monaco-editor';

  type ExtraLibs = Record<string, { content: string; version: number }>;

  /** A diagnostic as a message to the window carries it: its file by name */
  export interface Diagnostic extends Omit<typescript.Diagnostic, 'file' | 'relatedInformation'> {
    file: { fileName: string } | undefined;
    relatedInformation?: Diagnostic[];
  }

  /** The language service's host as well: the files it knows are the window's models and extra libs */
  export class TypeScriptWorker {
    constructor(context: worker.IWorkerContext, data: { compilerOptions: typescript.CompilerOptions; extraLibs: ExtraLibs });
    static clearFiles(diagnostics: typescript.Diagnostic[]): Diagnostic[];
    protected _languageService: typescript.LanguageService;
    protected _extraLibs: ExtraLibs;
    protected _getScriptText(file: string): string | undefined;
    getScriptVersion(file: string): string;
    getScriptFileNames(): string[];
    getSyntacticDiagnostics(file: string): Promise<Diagnostic[]>;
    getSemanticDiagnostics(file: string): Promise<Diagnostic[]>;
    getSuggestionDiagnostics(file: string): Promise<Diagnostic[]>;
    getCompletionsAtPosition(file: string, position: number): Promise<typescript.CompletionInfo | undefined>;
    updateExtraLibs(libs: ExtraLibs): Promise<void>;
  }
}

declare module 'monaco-editor/esm/vs/language/typescript/lib/typescriptServices.js' {
  import type ts from 'typescript';
  export const typescript: typeof ts;
}

declare module 'monaco-editor/esm/vs/common/initialize.js' {
  import type { worker } from 'monaco-editor';

  /** Starts a worker over what `create` answers, given what the window made the worker with */
  export function initialize<Data>(create: (context: worker.IWorkerContext, data: Data) => object): void;
}
