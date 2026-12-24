// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { press } from '@apackdev/sdk/testing/fe';
import { closeTexts, openText } from '../../../_support/text-editor.ts';

afterEach(closeTexts);

it('an empty line goes with Backspace at the very start too, where there is no line to join it with', async () => {
  const editor = openText('One');
  editor.commands.insertContentAt(0, { type: 'paragraph' });
  editor.commands.setTextSelection(1);
  editor.view.focus();
  const lines = () => editor.state.doc.children.map((line) => line.textContent);
  expect(lines()).toEqual(['', 'One']);
  await press('Backspace');
  expect(lines()).toEqual(['One']);
  // One with a text stays
  await press('Backspace');
  expect(lines()).toEqual(['One']);
});
