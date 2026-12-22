import { afterEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import ScopeSection from '#features/library/fe/components/search-index/ScopeSection.vue';
import { input, mount, press, unmountAll } from '../../../_support/page.ts';

afterEach(unmountAll);

it('a suggested document is found, taken and put away from the search input', async () => {
  const update = vi.fn();
  await mount(ScopeSection, {
    modelValue: {
      name: '',
      description: '',
      excludeAllSubfolders: false,
      excludedFolderIds: [],
      excludedDocumentIds: [],
      enableSectionIndexing: false,
      segmentRules: [],
      constructTemplate: '',
    },
    'onUpdate:modelValue': update,
  });
  const search = input('Search documents to exclude');
  const type = async (text: string) => {
    search.value = text;
    search.dispatchEvent(new Event('input'));
    await nextTick();
  };
  search.focus();

  await type('doc-100');
  await press('ArrowDown');
  await press('ArrowDown');
  const active = document.getElementById(search.getAttribute('aria-activedescendant')!)!;
  expect(active.getAttribute('aria-selected')).toBe('true');
  await press('Enter');
  const [{ excludedDocumentIds }] = update.mock.lastCall!;
  expect(excludedDocumentIds).toHaveLength(1);
  expect(document.querySelector('[role="listbox"]')).toBeNull();

  await type('doc-100');
  expect(document.querySelector('[role="listbox"]')).not.toBeNull();
  await press('Escape');
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  expect(document.activeElement).toBe(search);
});
