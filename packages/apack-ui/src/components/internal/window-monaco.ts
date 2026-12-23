type Monaco = typeof import('monaco-editor');

/** The Monaco the app put on its window, absent where nothing did (a page that loads no editor) */
export function windowMonaco(): Monaco | undefined {
  return (window as Window & { monaco?: Monaco }).monaco;
}
