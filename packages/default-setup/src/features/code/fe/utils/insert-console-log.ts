import type { editor } from 'monaco-editor';
import type { Monaco } from '@apackdev/ui/monaco/load';

/** Puts a `console.log` of what is selected on the line below it, or an empty one with the cursor in it */
export const insertConsoleLog = (monaco: Monaco): editor.IActionDescriptor => ({
  id: 'insert-console-log',
  label: 'Insert Console Log',
  keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyL],
  contextMenuGroupId: 'navigation',
  contextMenuOrder: 1.5,
  run(editor) {
    const selection = editor.getSelection();
    const model = editor.getModel();
    if (!selection || !model) return;
    const line = selection.getEndPosition().lineNumber;
    const end = model.getLineMaxColumn(line);
    const indent = model.getLineContent(line).match(/^\s*/)![0];
    const selected = model.getValueInRange(selection);
    const name = /['\\\n]/.test(selected) ? JSON.stringify(selected) : `'${selected}'`;

    editor.executeEdits(
      'insert-console-log',
      [
        {
          range: new monaco.Range(line, end, line, end),
          text: `\n${indent}console.log(${selected && `${name}, ${selected}`})`,
        },
      ],
      ([{ range }]) => {
        const cursor = range.getEndPosition().delta(0, selected ? 0 : -1);
        return [monaco.Selection.fromPositions(cursor)];
      },
    );
  },
});
