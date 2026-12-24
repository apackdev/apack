// What writes the content a pack ships, by what its manifest says of each part.
import type { ContentManifest } from '../framework/pack-manifest.ts';
import type { ContentApplier } from '../utils/apply.ts';
import { createFormatApplier } from './format-applier.ts';

export const contentAppliers = (content: Readonly<Record<string, ContentManifest>> = {}): ContentApplier[] =>
  Object.entries(content).map(([key, entry]) => createFormatApplier({ key, ...entry }));
