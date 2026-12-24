import type { editor } from 'monaco-editor';
import { currentTheme, onThemeChange, tokenColor, type ThemeName, type TokenName } from '../../theme.ts';
import type { Monaco } from '../load.ts';

/** Monaco has one theme for all the editors of a window, by its name */
const THEME = 'apack';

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

/**
 * How strongly a mark is laid behind code, and how much is left of code that nothing uses: no stronger, and no less, than
 * every colour of the code can still be read at
 */
const MARKS: Record<ThemeName, { selected: number; found: number; changed: number; unused: number }> = {
  dark: { selected: 0.35, found: 0.35, changed: 0.28, unused: 0.77 },
  light: { selected: 0.25, found: 0.22, changed: 0.14, unused: 0.85 },
};

/** Monaco's theme in the colours `color` gives for the app's */
function monacoTheme(theme: ThemeName, color: (name: TokenName, opacity?: number) => string): editor.IStandaloneThemeData {
  const marks = MARKS[theme];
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
      'editor.selectionBackground': color('accent', marks.selected),
      'editor.inactiveSelectionBackground': color('accent', 0.2),
      'editor.selectionHighlightBackground': color('accent', 0.18),
      'editor.wordHighlightBackground': color('fg-subtle', 0.14),
      'editor.wordHighlightStrongBackground': color('fg-subtle', 0.2),
      'editor.findMatchBackground': color('warning', marks.found),
      'editor.findMatchBorder': color('warning-text'),
      'editor.findMatchHighlightBackground': color('warning', marks.found),
      'editor.rangeHighlightBackground': color('hover', 0.45),
      // Of this color Monaco takes the opacity alone
      'editorUnnecessaryCode.opacity': color('fg', marks.unused),
      'editorCursor.foreground': color('fg'),
      'editorWhitespace.foreground': color('line-strong'),
      'editorIndentGuide.background1': color('line'),
      'editorIndentGuide.activeBackground1': color('line-strong'),
      'editorLineNumber.foreground': color('fg-subtle'),
      'editorLineNumber.activeForeground': color('fg-muted'),
      'editorGutter.background': color('surface'),
      'editorBracketHighlight.foreground1': color('tag-7'),
      'editorBracketHighlight.foreground2': color('tag-8'),
      'editorBracketHighlight.foreground3': color('tag-1'),
      'editorBracketHighlight.unexpectedBracket.foreground': color('danger-text'),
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

      'diffEditor.insertedLineBackground': color('success', 0.1),
      'diffEditor.insertedTextBackground': color('success', marks.changed),
      'diffEditor.removedLineBackground': color('danger', 0.1),
      'diffEditor.removedTextBackground': color('danger', marks.changed),
      'diffEditor.diagonalFill': color('line'),
      'diffEditor.border': color('line'),
      'diffEditor.unchangedRegionBackground': color('raised'),
      'diffEditor.unchangedRegionForeground': color('fg-muted'),
    },
  };
}

/** Draws every editor in the window's colours, and again whenever the window changes theme, until the function it returns is called */
export function followAppTheme(monaco: Monaco): () => void {
  const define = () => {
    monaco.editor.defineTheme(THEME, monacoTheme(currentTheme(), tokenColor));
    monaco.editor.setTheme(THEME);
  };
  define();
  return onThemeChange(define);
}
