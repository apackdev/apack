// What a note's text derives: its `linkTargets` and its REFERENCES relations, whoever wrote the text
import type { ProjectionDefinitions } from '@apackdev/sdk/framework';
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { resolveReferencesTo, syncReferences } from './repository/link-utils.ts';

const sync = (id: IdOf) => {
  const note = query.withTrashed.ids(id).pickOne(['content']);
  if (note) syncReferences(id, (note.content as string | undefined) ?? '');
};

export const noteProjections = {
  references: {
    from: ['Note'],
    apply(ids) {
      for (const id of ids as IdOf[]) {
        sync(id);
        // The links other notes' text already makes to one that has just arrived
        resolveReferencesTo(id);
      }
    },
  },
} satisfies ProjectionDefinitions;
