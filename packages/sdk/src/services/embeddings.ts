// Embedding the text that waits for it. The data never calls a model: a write to a field that an entity's `embed` names
// leaves the row waiting, and whoever wrote it runs `embedPending`, which embeds the text with `services.inference` and
// stores the vectors.
import { _boundAppEars } from '../ears/index.ts';
import { boundHost } from '../runtime/host-runtime.ts';

/** How many rows `embedPending` stored, and how many of them it read again because their text had changed meanwhile */
export interface EmbedPendingResult {
  stored: number;
  stale: number;
}

/**
 * Embeds every row that waits, of `types` or of every entity that declares `embed`, until none does: `batch` rows (100
 * unless given) to a model call, with the model the entity names (`embed.model`) and the user's key for its provider. A
 * row whose text changes while a model reads it is stale: what the model answered isn't stored, and the row is embedded
 * again under its new text.
 */
export async function embedPending({
  types,
  batch = 100,
}: { types?: readonly string[]; batch?: number } = {}): Promise<EmbedPendingResult> {
  const { embeddings, transact } = _boundAppEars();
  const { inference } = boundHost().services;
  const result: EmbedPendingResult = { stored: 0, stale: 0 };
  for (const type of types ?? embeddings.types()) {
    for (;;) {
      const rows = embeddings.pending(type, batch);
      if (rows.length === 0) break;
      const values = rows.flatMap(({ texts }) => texts);
      const model = embeddings.ruleOf(type).model;
      const vectors = values.length > 0 ? (await inference.embedMany({ model, values })).embeddings : [];
      let at = 0;
      transact(() => {
        for (const row of rows) {
          if (embeddings.store(row, vectors.slice(at, (at += row.texts.length)))) result.stored++;
          else result.stale++;
        }
      });
    }
  }
  return result;
}

/** `text` embedded with the model that `type` declares, as `near` and `hybrid` take it: a search's vector */
export async function embedSearchText(type: string, text: string): Promise<number[]> {
  const { model } = _boundAppEars().embeddings.ruleOf(type);
  const { embedding } = await boundHost().services.inference.embed({ model, value: text });
  return embedding;
}
