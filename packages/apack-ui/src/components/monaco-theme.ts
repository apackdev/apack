import type { editor } from 'monaco-editor';
import { currentTheme, onThemeChange, tokenColor, type ThemeName, type TokenName } from '../theme.ts';

/** The theme every editor is given by name. Monaco has one theme for all its editors, so there is no other to name. */
export const MONACO_THEME = 'apack';

/** The rules Monaco's own languages ask a theme for, by what each writes */
const SYNTAX: Record<string, TokenName> = {
  'comment': 'syntax-comment',
  'keyword': 'syntax-keyword',
  'keyword.flow': 'syntax-meta',
  'keyword.json': 'syntax-keyword',
  'constant': 'syntax-keyword',
  'tag': 'syntax-keyword',
  'metatag': 'syntax-keyword',
  'string': 'syntax-string',
  'string.sql': 'syntax-string',
  'string.value.json': 'syntax-string',
  'attribute.value': 'syntax-string',
  'regexp': 'syntax-string',
  'number': 'syntax-number',
  'number.hex': 'syntax-number',
  'attribute.value.number.css': 'syntax-number',
  'attribute.value.unit.css': 'syntax-number',
  'attribute.value.hex.css': 'syntax-number',
  'type': 'syntax-type',
  'predefined.sql': 'syntax-function',
  'variable': 'syntax-variable',
  'variable.predefined': 'syntax-variable',
  'key': 'syntax-variable',
  'string.key.json': 'syntax-variable',
  'attribute.name': 'syntax-variable',
  'annotation': 'syntax-meta',
  'delimiter': 'fg-muted',
  'operator.sql': 'fg-muted',
};

/** Monaco's theme in the colours `color` gives for the app's */
export function monacoTheme(theme: ThemeName, color: (name: TokenName, opacity?: number) => string): editor.IStandaloneThemeData {
  return {
    base: theme === 'light' ? 'vs' : 'vs-dark',
    inherit: true,
    rules: [
      { token: '', foreground: color('fg').slice(1), background: color('surface').slice(1) },
      ...Object.entries(SYNTAX).map(([token, name]) => ({ token, foreground: color(name).slice(1) })),
    ],
    colors: {
      'foreground': color('fg'),
      'focusBorder': color('accent'),
      'widget.shadow': '#00000040',
      'icon.foreground': color('fg-muted'),

      'editor.background': color('surface'),
      'editor.foreground': color('fg'),
      'editor.lineHighlightBackground': color('hover', 0.45),
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': color('accent', 0.35),
      'editor.inactiveSelectionBackground': color('accent', 0.2),
      'editor.selectionHighlightBackground': color('accent', 0.18),
      'editor.wordHighlightBackground': color('fg-subtle', 0.2),
      'editor.wordHighlightStrongBackground': color('fg-subtle', 0.3),
      'editor.findMatchBackground': color('warning', 0.5),
      'editor.findMatchHighlightBackground': color('warning', 0.25),
      'editorCursor.foreground': color('fg'),
      'editorWhitespace.foreground': color('line-strong'),
      'editorIndentGuide.background1': color('line'),
      'editorIndentGuide.activeBackground1': color('line-strong'),
      'editorLineNumber.foreground': color('fg-subtle', 0.7),
      'editorLineNumber.activeForeground': color('fg-muted'),
      'editorGutter.background': color('surface'),
      'editorBracketMatch.background': color('fg-subtle', 0.15),
      'editorBracketMatch.border': color('line-strong'),
      'editorCodeLens.foreground': color('fg-subtle'),
      'editorGhostText.foreground': color('fg-subtle'),
      'editorLink.activeForeground': color('accent-text'),
      'editorOverviewRuler.border': '#00000000',
      'editorStickyScroll.background': color('surface'),
      'editorStickyScrollHover.background': color('hover'),
      'editorError.foreground': color('danger-text'),
      'editorWarning.foreground': color('warning-text'),
      'editorInfo.foreground': color('info-text'),

      'editorWidget.background': color('overlay'),
      'editorWidget.foreground': color('fg'),
      'editorWidget.border': color('line-strong'),
      'editorHoverWidget.background': color('overlay'),
      'editorHoverWidget.border': color('line-strong'),
      'editorSuggestWidget.background': color('overlay'),
      'editorSuggestWidget.border': color('line-strong'),
      'editorSuggestWidget.foreground': color('fg'),
      'editorSuggestWidget.selectedBackground': color('selected'),
      'editorSuggestWidget.selectedForeground': color('fg'),
      'editorSuggestWidget.highlightForeground': color('accent-text'),
      'editorSuggestWidget.focusHighlightForeground': color('accent-text'),
      'input.background': color('raised'),
      'input.foreground': color('fg'),
      'input.border': color('line-strong'),
      'input.placeholderForeground': color('fg-subtle'),
      'inputOption.activeBackground': color('accent', 0.35),
      'inputOption.activeForeground': color('fg'),
      'button.background': color('accent'),
      'button.foreground': color('fg-on-accent'),
      'list.hoverBackground': color('hover'),
      'list.focusBackground': color('selected'),
      'list.activeSelectionBackground': color('selected'),
      'list.activeSelectionForeground': color('fg'),
      'list.inactiveSelectionBackground': color('selected'),
      'list.highlightForeground': color('accent-text'),
      'menu.background': color('overlay'),
      'menu.foreground': color('fg'),
      'menu.selectionBackground': color('selected'),
      'menu.selectionForeground': color('fg'),
      'menu.separatorBackground': color('line'),
      'menu.border': color('line-strong'),
      'quickInput.background': color('overlay'),
      'quickInput.foreground': color('fg'),
      'textLink.foreground': color('accent-text'),
      'textLink.activeForeground': color('accent-text'),
      'peekView.border': color('accent'),
      'peekViewEditor.background': color('sunken'),
      'peekViewEditorGutter.background': color('sunken'),
      'peekViewResult.background': color('raised'),
      'peekViewTitle.background': color('raised'),

      'scrollbar.shadow': '#00000000',
      'scrollbarSlider.background': color('fg-subtle', 0.25),
      'scrollbarSlider.hoverBackground': color('fg-subtle', 0.4),
      'scrollbarSlider.activeBackground': color('fg-subtle', 0.55),

      'diffEditor.insertedLineBackground': color('success', 0.12),
      'diffEditor.insertedTextBackground': color('success', 0.28),
      'diffEditor.removedLineBackground': color('danger', 0.12),
      'diffEditor.removedTextBackground': color('danger', 0.28),
      'diffEditor.diagonalFill': color('line'),
      'diffEditor.border': color('line'),
      'diffEditor.unchangedRegionBackground': color('raised'),
      'diffEditor.unchangedRegionForeground': color('fg-muted'),
    },
  };
}

/** Defines `MONACO_THEME` in the window's colours, and again whenever the window changes theme, until the function it returns is called */
export function followAppTheme(monaco: typeof import('monaco-editor')): () => void {
  const define = () => {
    monaco.editor.defineTheme(MONACO_THEME, monacoTheme(currentTheme(), tokenColor));
    monaco.editor.setTheme(MONACO_THEME);
  };
  define();
  return onThemeChange(define);
}
