import type { Monaco } from './load.ts';

const LANGUAGES = new Map(
  Object.entries({
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    vue: 'html',
    html: 'html',
    htm: 'html',
    css: 'css',
    scss: 'scss',
    sass: 'scss',
    less: 'less',
    json: 'json',
    jsonc: 'json',
    xml: 'xml',
    yaml: 'yaml',
    yml: 'yaml',
    py: 'python',
    java: 'java',
    c: 'c',
    cpp: 'cpp',
    cs: 'csharp',
    go: 'go',
    rs: 'rust',
    php: 'php',
    rb: 'ruby',
    swift: 'swift',
    kt: 'kotlin',
    sh: 'shell',
    bash: 'shell',
    ps1: 'powershell',
    md: 'markdown',
    sql: 'sql',
  }),
);

/** The language an editor reads a file in, by the file's extension */
export function getLanguageFromPath(path: string): string {
  return LANGUAGES.get(path.split('.').pop()!.toLowerCase()) ?? 'plaintext';
}

/**
 * Sets up the languages, once for the window. Nothing changes what is set here afterwards: a change to TypeScript's
 * defaults restarts its worker under every open editor. What one script needs of its own is `scripts.ts`.
 */
export function setUpLanguages(monaco: Monaco): void {
  const { typescriptDefaults, javascriptDefaults } = monaco.typescript;
  // A file no editor shows is not read again each time a script opens or closes
  for (const defaults of [typescriptDefaults, javascriptDefaults]) {
    defaults.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false, onlyVisible: true });
  }

  // A `.vue` file is read as HTML, where the elements of a line are laid out as any other
  const { htmlDefaults } = monaco.html;
  htmlDefaults.setOptions({
    ...htmlDefaults.options,
    format: { ...htmlDefaults.options.format!, unformatted: '', contentUnformatted: 'pre,code,textarea', maxPreserveNewLines: 2 },
  });
}
