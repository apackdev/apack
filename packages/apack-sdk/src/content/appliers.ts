// What writes the content a pack ships, by what its manifest says of each part.
import type { ContentManifest } from '../framework/pack-manifest.ts';
import type { ContentEditPolicy } from '../framework/declaration-types.ts';
import type { ContentApplier } from '../utils/apply.ts';
import { createCommandsApplier, createDocumentsApplier } from './document-appliers.ts';
import { createFormatApplier } from './format-applier.ts';

type OnUserEdit = { readonly onUserEdit?: ContentEditPolicy };

/** The content the SDK reads itself, into entities of its own. A manifest says no more of these than `onUserEdit` */
const SDK_CONTENT: Readonly<Record<string, (policy: OnUserEdit) => ContentApplier>> = {
  documents: createDocumentsApplier,
  commands: createCommandsApplier,
};

export const contentAppliers = (content: Readonly<Record<string, ContentManifest>> = {}): ContentApplier[] =>
  Object.entries(content).map(([key, { onUserEdit, entities = [], identity, relKind, media }]) => {
    const policy = onUserEdit && { onUserEdit };
    return Object.hasOwn(SDK_CONTENT, key)
      ? SDK_CONTENT[key]!({ ...policy })
      : createFormatApplier({
          key,
          entities: [...entities],
          ...(identity && { identity: [...identity] }),
          ...(relKind && { relKind }),
          ...(media && { media }),
          ...policy,
        });
  });
