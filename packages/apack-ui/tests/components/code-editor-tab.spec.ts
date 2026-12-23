// @vitest-environment jsdom
// Leaving a code editor without a mouse. Monaco is stood in for by a field that takes Tab, and takes Escape while a
// suggestion is open, as it does: a key it uses is prevented and goes no further.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing/fe';
import UnifiedMonacoEditor from '../../src/components/UnifiedMonacoEditor.vue';
import { mount, press, unmountAll } from '../_support/mount.ts';

const monaco = vi.hoisted(() => ({ suggesting: false, ariaLabel: undefined as string | undefined }));
vi.mock('@guolao/vue-monaco-editor', () => ({
  VueMonacoDiffEditor: () => null,
  VueMonacoEditor: (props: { options: { ariaLabel?: string } }) => {
    monaco.ariaLabel = props.options.ariaLabel;
    return h('textarea', {
      onKeydown: (event: KeyboardEvent) => {
        if (event.key === 'Escape' ? !monaco.suggesting : event.key !== 'Tab') return;
        monaco.suggesting = false;
        event.preventDefault();
        event.stopPropagation();
      },
    });
  },
}));

beforeEach(async () => {
  startFeTestRuntime({ catalog: { dsl: () => [], subscribe: () => () => {} } as never });
  await mount(UnifiedMonacoEditor, { modelValue: 'one' });
  document.querySelector('textarea')!.focus();
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
});

/** Whether Tab is left for the browser to move the focus with */
const tabLeaves = () => press('Tab');

it('indents with Tab, and leaves with the Tab that follows Escape', async () => {
  expect(await tabLeaves()).toBe(false);

  await press('Escape');
  await press('Shift');
  expect(await tabLeaves()).toBe(true);
  // Back in the text, Tab indents again
  expect(await tabLeaves()).toBe(false);
});

it('stays when something else came after Escape', async () => {
  await press('Escape');
  await press('a');
  expect(await tabLeaves()).toBe(false);

  await press('Escape');
  document.querySelector('textarea')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  expect(await tabLeaves()).toBe(false);
});

it('stays when Escape closed a suggestion', async () => {
  monaco.suggesting = true;
  await press('Escape');
  expect(await tabLeaves()).toBe(false);
});

it('says how to leave it, where Tab is kept', async () => {
  expect(monaco.ariaLabel).toContain('Press Escape, then Tab');
  await mount(UnifiedMonacoEditor, { modelValue: 'one', readOnly: true });
  expect(monaco.ariaLabel).toBeUndefined();
});
