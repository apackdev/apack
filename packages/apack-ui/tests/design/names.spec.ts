// @vitest-environment jsdom
// What a screen reader calls the parts that show no words
import { afterEach, expect, it } from 'vitest';
import { h } from 'vue';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import ImageLightbox from '../../src/design/ImageLightbox.vue';
import NameSaveHeader from '../../src/design/NameSaveHeader.vue';

afterEach(unmountAll);

it('labels the input its slot is filled with', async () => {
  await mount(NameSaveHeader, { label: 'Name' }, { default: ({ inputId }: { inputId: string }) => h('input', { id: inputId }) });
  expect(document.querySelector('input')!.labels![0].textContent!.trim()).toBe('Name');
});

it('opens the image actions from the keyboard and not on a mouse click', async () => {
  await mount(ImageLightbox, { modelValue: true, imageSrc: 'data:image/png;base64,' });
  const image = byRole('button', 'Image actions');

  image.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  await Promise.resolve();
  expect(document.querySelector('[role="menu"]')).toBeNull();

  image.focus();
  await press('Enter');
  expect(document.activeElement?.textContent?.trim()).toBe('Copy image');
  await press('ArrowDown');
  expect(document.activeElement?.textContent?.trim()).toBe('Download image');
  await press('Escape');
  expect(document.querySelector('[role="menu"]')).toBeNull();
  // The dialog is still there: Escape closed the menu over it
  expect(byRole('button', 'Close image preview')).toBeTruthy();
});
