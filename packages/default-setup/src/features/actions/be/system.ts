import { state } from '#generated/state.ts';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '@apackdev/sdk/events';
import { settingsOf } from '#generated/settings.ts';
import type { HostLifecycleEvents } from '@apackdev/sdk/framework';
import type { IdOf, SystemOf } from '@apackdev/sdk/define';
import type { Contract } from './contract.ts';
import { actionQueries, actionCommands } from './repository/index.ts';
import { createLogger } from '@apackdev/sdk/logger';
import { toMap, toIdentifierSet, mapScalar } from '@apackdev/sdk/utils';
import { exportActions } from './repository/export-actions.ts';
import { errorMessage } from '@apackdev/sdk/utils/pure';

const logger = createLogger('actions');

/**
 * The actions system writes actions. What a window shows of them is the feature's views (`views.ts`) — the actions
 * surface's list and open action, and the flows editor's palette — which run again after each of these writes, so
 * nothing here says who is looking.
 */
/**
 * A window's writes to its actions and its imports and exports, each answered to whoever asked: what it did, or why
 * it could not be done
 */
export const actionsSystem: SystemOf<Contract> = state<
  {},
  IncomingOnlyEventsOf<Contract> | Extract<HostLifecycleEvents, { type: 'FEATURE_SETTINGS_UPDATED' }>,
  NormalizeAsks<ContractAsks<Contract>>
>()({
  on: {
    FEATURE_SETTINGS_UPDATED: ({ changes }) => {
      const categoryChanges = changes?.categories;

      if (!categoryChanges) return;

      const renames = toMap(categoryChanges.renames);
      // Categories use 'name' property as identifier
      const removed = toIdentifierSet(categoryChanges.removed, (item) => String(item.name));

      if (!renames.size && !removed.size) return;

      // Fallback to first available category or 'Utility'
      const firstCategoryName = (): string | undefined => settingsOf('actions').get()?.categories?.[0]?.name || 'Utility';

      for (const a of actionQueries.all()) {
        const nextCategory = mapScalar(a.category, renames, removed, firstCategoryName);

        if (nextCategory !== a.category) actionCommands.update(a.id, { category: nextCategory });
      }
    },
  },
  answers: {
    CREATE_ACTION: (args) => {
      actionCommands.create({
        label: args.label,
        input: args.input,
        actionFn: args.actionFn,
        output: args.output,
        description: args.description,
        category: args.category,
      });
    },
    UPDATE_ACTION: (args) => {
      actionCommands.update(args.actionId as IdOf, {
        label: args.label,
        input: args.input,
        actionFn: args.actionFn,
        output: args.output,
        description: args.description,
        category: args.category,
      });
    },
    DELETE_ACTION: (args) => {
      actionCommands.delete(args.actionId as IdOf);
    },
    IMPORT_ACTIONS: ({ actions: importData }, { refuse }) => {
      logger.info('Importing actions', { count: Array.isArray(importData) ? importData.length : 0 });

      if (!Array.isArray(importData)) throw refuse('invalid', 'Invalid import data: expected an array of actions');

      const errors: string[] = [];
      let count = 0;

      for (let i = 0; i < importData.length; i++) {
        const item = importData[i];
        if (!item.label || !item.actionFn) {
          errors.push(`Action at index ${i} is missing required fields (label, actionFn)`);
          continue;
        }

        try {
          actionCommands.create({
            label: item.label,
            input: item.input || {},
            actionFn: item.actionFn,
            output: item.output,
            description: item.description,
            category: item.category,
          });
          count++;
        } catch (err) {
          errors.push(`Failed to create action "${item.label}": ${errorMessage(err)}`);
        }
      }

      if (count === 0 && errors.length > 0) throw refuse('invalid', errors.join('\n'));

      logger.info('Actions import complete', { count, errors: errors.length });
      return { count, ...(errors.length > 0 ? { errors } : {}) };
    },
    EXPORT_ACTIONS: ({ directory }) => {
      logger.info('Exporting actions', { directory });
      const exported = exportActions(directory);
      logger.info('Actions export complete', exported);
      return exported;
    },
  },
});

export default actionsSystem;
