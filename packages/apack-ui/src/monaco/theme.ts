import type { Monaco } from './load.ts';

export interface EditorColors {
  dark: boolean;
  /** As `#rrggbb` */
  background: string;
  foreground: string;
}

const COLORS: EditorColors = { dark: true, background: '#1e1e1e', foreground: '#d4d4d4' };

/** Draws every editor in these colours. Monaco has one theme for all its editors, so no editor names one. */
export function applyEditorTheme(monaco: Monaco, { dark, background, foreground }: EditorColors = COLORS): void {
  monaco.editor.defineTheme('apack', {
    base: dark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [],
    colors: { 'editor.background': background, 'editor.foreground': foreground },
  });
  monaco.editor.setTheme('apack');
}
