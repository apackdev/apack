import { watch } from 'vue';
import type { editor } from 'monaco-editor';

/**
 * Makes `text` the text of a model by one edit of the part that differs, so the cursor and the scroll stay where they
 * are, and undo takes it back
 */
export function setModelText(model: editor.ITextModel, text: string): void {
  const old = model.getValue();
  const next = text.replace(/\r\n?|\n/g, model.getEOL());
  if (old === next) return;

  const shorter = Math.min(old.length, next.length);
  let start = 0;
  while (start < shorter && old[start] === next[start]) start++;
  let end = 0;
  while (end < shorter - start && old[old.length - 1 - end] === next[next.length - 1 - end]) end++;
  // An emoji is two of a string's places, and the edit takes both or neither
  if (/[\uD800-\uDBFF]/.test(old.charAt(start - 1))) start--;
  if (/[\uDC00-\uDFFF]/.test(old.charAt(old.length - end))) end--;

  const from = model.getPositionAt(start);
  const to = model.getPositionAt(old.length - end);
  const range = { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column };
  model.pushStackElement();
  model.pushEditOperations(null, [{ range, text: next.slice(start, next.length - end) }], () => null);
  model.pushStackElement();
}

/**
 * Keeps a model's text and `value` the same: `typed` is told what the user types, and the model follows any other change
 * of `value`. It ends with the scope it is called in.
 */
export function bindModelText(model: editor.ITextModel, value: () => string, typed: (text: string) => void): void {
  let text = value();
  let given = false;
  watch(value, (next) => {
    if (next === text) return;
    text = next;
    given = true;
    setModelText(model, next);
    given = false;
  });
  model.onDidChangeContent(() => {
    if (given) return;
    text = model.getValue();
    typed(text);
  });
}
