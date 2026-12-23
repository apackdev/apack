// @vitest-environment jsdom
// What a screen reader calls the parts that show no words
import { afterEach, expect, it } from 'vitest';
import { h } from 'vue';
import { mount, unmountAll } from '@apackdev/sdk/testing/fe';
import NameSaveHeader from '../../src/design/NameSaveHeader.vue';

afterEach(unmountAll);

it('labels the input its slot is filled with', async () => {
  await mount(NameSaveHeader, { label: 'Name' }, { default: ({ inputId }: { inputId: string }) => h('input', { id: inputId }) });
  expect(document.querySelector('input')!.labels![0].textContent!.trim()).toBe('Name');
});
