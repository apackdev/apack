import { query } from '#generated/ears.ts';
import { EARS } from '#generated/ears.ts';
import type { BrowserTabEntity, SavedTab, BrowserBookmarkEntity, SavedBookmark } from '../types.ts';
import { normalizeSavedTabs } from './normalize-tabs.ts';
import { browserCommands } from './commands.ts';
import { createLogger } from '@apackdev/sdk/logger';

const logger = createLogger('browser');

function tabToDTO(entity: BrowserTabEntity): SavedTab {
  return {
    id: entity.id,
    url: entity.url,
    title: entity.title,
    favicon: entity.favicon,
    displayOrder: entity.displayOrder,
    isMuted: entity.isMuted,
    groupId: entity.groupId,
  };
}

function bookmarkToDTO(entity: BrowserBookmarkEntity): SavedBookmark {
  return {
    url: entity.url,
    title: entity.title,
    favicon: entity.favicon,
    displayOrder: entity.displayOrder,
  };
}

export const browserQueries = {
  allTabs: (): SavedTab[] => {
    const entities = query(EARS.Entity.BrowserTab).pickAll();
    const rawTabs = entities.sort((a, b) => a.displayOrder - b.displayOrder).map(tabToDTO);
    const normalized = normalizeSavedTabs(rawTabs);

    if (normalized.invalidCount > 0 || normalized.duplicateIdCount > 0) {
      logger.warn('Repairing persisted browser tabs', {
        rawCount: rawTabs.length,
        repairedCount: normalized.tabs.length,
        invalidCount: normalized.invalidCount,
        duplicateIdCount: normalized.duplicateIdCount,
      });
      browserCommands.syncTabs(normalized.tabs);
    }

    return normalized.tabs;
  },
  allBookmarks: (): SavedBookmark[] => {
    const entities = query(EARS.Entity.BrowserBookmark).pickAll();
    return entities.sort((a, b) => a.displayOrder - b.displayOrder).map(bookmarkToDTO);
  },
} as const;
