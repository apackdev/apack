// What writes the content a pack ships, by what its manifest says of each part.
import type { ContentManifest } from '../framework/pack-manifest.ts';
import type { ContentApplier } from '../utils/apply.ts';
import { createFormatApplier } from './format-applier.ts';

export const contentAppliers = (content: Readonly<Record<string, ContentManifest>> = {}): ContentApplier[] =>
  Object.entries(content).map(([key, { onUserEdit, entities, identity, relKind, media }]) =>
    createFormatApplier({
      key,
      entities: [...entities],
      identity: [...identity],
      ...(relKind && { relKind }),
      ...(media && { media }),
      ...(onUserEdit && { onUserEdit }),
    }),
  );
