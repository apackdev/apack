// What a text finds in Settings: its own search draws the settings that it finds, each under the page it is on, and the
// search across everything lists those pages.
import { effectScope } from 'vue';
import type { SearchArgs, SearchHit } from '@apackdev/sdk/define';
import type { SettingsCatalog } from '@apackdev/sdk/framework';
import { foundInForm } from '@apackdev/ui/components/SchemaForm';
import { windowSettings } from '@/runtime/settings';
import { declarationOf } from './forms.ts';
import { useSettingsPages, type SettingsPageEntry } from './page-list.ts';

/** A page that is found, by its own words or by settings that are drawn on it */
export interface FoundPage {
  page: SettingsPageEntry;
  /** Those settings, by name */
  settings: string[];
}

/** The pages that every word is found on, those that are called so first */
export function foundPages(query: string, pages: readonly SettingsPageEntry[], catalog: SettingsCatalog | undefined): FoundPage[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const isIn = (...texts: (string | undefined)[]) => {
    const text = texts.join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const found = pages.flatMap((page): FoundPage[] => {
    const declaration = words.length > 0 && page.settings && declarationOf(catalog, page.settings);
    const settings = declaration
      ? foundInForm(query, declaration.schema, declaration.layout)
      : (words.length > 0 && page.finds?.names(query)) || [];
    return settings.length > 0 || isIn(page.title, page.description, page.detail, page.words) ? [{ page, settings }] : [];
  });
  const isNamed = ({ page }: FoundPage) => isIn(page.title);
  return [...found.filter(isNamed), ...found.filter((one) => !isNamed(one))];
}

/** What the search across everything finds in Settings as it is now */
export function searchSettings({ text, limit }: SearchArgs): SearchHit[] {
  const scope = effectScope(true);
  try {
    const pages = scope.run(() => useSettingsPages().pages.value)!;
    return foundPages(text, pages, windowSettings.getSnapshot()?.catalog)
      .slice(0, limit)
      .map(({ page: { id, title, detail, description }, settings }) => ({
        id,
        title,
        detail: [detail, settings.join(', ') || description].filter(Boolean).join(' · '),
        open: { type: 'PAGE.OPEN', page: id },
      }));
  } finally {
    scope.stop();
  }
}
