// Which rows wait for their text to be embedded, and storing what a model answered. Nothing here asks a model:
// `embedPending` of the services does, with the user's key.
import type { EarsEngine } from '@elmdb/ears';
import { EMBEDDED_BY, embedIndex, type EmbedRule, type RowRules } from './row-rules.ts';
import { entityTypeOf } from './row-ids.ts';
import type { EARS } from './types.ts';

/** A row whose text waits, and the parts it is embedded in */
export interface PendingRow {
  id: EARS.EntityId;
  texts: readonly string[];
}

export interface Embeddings {
  /** The entities that declare `embed` */
  types(): string[];
  /** What an entity declares; throws for one that declares no `embed` */
  ruleOf(type: string): EmbedRule;
  /** Up to `limit` of an entity's rows that wait, those in the trash not among them */
  pending(type: string, limit: number): PendingRow[];
  /**
   * Stores a vector for each of the row's texts, unless they changed since `pending` answered them: then it answers
   * `false`, and the row waits still
   */
  store(row: PendingRow, vectors: readonly (readonly number[])[]): boolean;
}

/** What a text is embedded by. A row embedded by anything else waits as one that never was */
const signatureOf = ({ model, chunk = 'whole', from }: EmbedRule) => JSON.stringify([model, chunk, ...from]);

const HEADING = /^(?=#{1,6} )/m;

function chunksOf(text: string, chunk: EmbedRule['chunk']): string[] {
  const parts = chunk === 'paragraph' ? text.split(/\n\s*\n/) : chunk === 'heading' ? text.split(HEADING) : [text];
  return parts.map((part) => part.trim()).filter((part) => part !== '');
}

export function createEmbeddings({
  engine,
  rulesOf,
  write,
}: {
  engine: EarsEngine;
  rulesOf(type: string): RowRules | undefined;
  /** Runs what writes, in a unit */
  write<T>(run: () => T): T;
}): Embeddings {
  const ruleOf = (type: string): EmbedRule => {
    const rule = rulesOf(type)?.embed;
    if (!rule) throw new TypeError(`The entity ${type} declares no \`embed\``);
    return rule;
  };
  const textsOf = (id: string, { from, chunk }: EmbedRule): string[] =>
    from.flatMap((field) => {
      const held = engine.getField(id, field);
      return (Array.isArray(held) ? held : [held]).filter((one) => typeof one === 'string').flatMap((text) => chunksOf(text, chunk));
    });

  return {
    types: () => Object.keys(engine.admin.getSchema().types ?? {}).filter((type) => rulesOf(type)?.embed !== undefined),
    ruleOf,
    pending(type, limit) {
      const rule = ruleOf(type);
      const by = signatureOf(rule);
      const waiting = (is: object, n: number) => (n > 0 ? engine.query.of(type).where(EMBEDDED_BY, is).limit(n).ids() : []);
      // Looked up in the index, each of the three: "not this one" would read every row
      const ids = waiting({ isNull: true }, limit);
      ids.push(...waiting({ lt: by }, limit - ids.length));
      ids.push(...waiting({ gt: by }, limit - ids.length));
      return ids.map((id) => ({ id: id as EARS.EntityId, texts: textsOf(id, rule) }));
    },
    store({ id, texts }, vectors) {
      const rule = ruleOf(entityTypeOf(id));
      const held = engine.get(id);
      if (!held || held.trashed) return false;
      const now = textsOf(id, rule);
      if (now.length !== texts.length || now.some((text, index) => text !== texts[index])) return false;
      return write(() => {
        engine.setEmbeddings(embedIndex(rule), id, vectors);
        engine.patch(id, { [EMBEDDED_BY]: signatureOf(rule) });
        return true;
      });
    },
  };
}
