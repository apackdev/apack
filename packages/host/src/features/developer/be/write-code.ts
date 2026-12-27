// The console's code from a request in words. It is written by the agent that gives short answers, whichever pack has one
// (the role `agents`), or by a model the request names, and told what this database holds and what the console's code may call.
import { getDesignated, hasDesignation } from '@apackdev/sdk';
import { boundEars, entityTypeOf } from '@apackdev/sdk/ears';
import { untypedAsk } from '@apackdev/sdk/events';
import type { CommandScope } from '@apackdev/sdk/framework';
import { isModelId, errorMessage } from '@apackdev/sdk/utils/pure';
import { services } from '@apackdev/sdk/services';
import type { CodeRequest, DataCatalog } from '../data.ts';
import { examplesOf } from '../starters.ts';
import { readCatalog } from './data.ts';

type Kind = CodeRequest['kind'];

/** Code for the console that does what `words` say, for a person to look at before they run it */
export async function writeCode(
  { kind, words, model }: { kind: Kind; words: string; model?: string },
  { refuse, signal }: Pick<CommandScope<'no-answer'>, 'refuse' | 'signal'>,
): Promise<string> {
  const asked = { system: instructionsFor(kind), text: words };
  const answering = model ? askModel(model, asked, signal) : askAgent(asked, signal);
  const code = withoutFence(
    await answering.catch((error: unknown) => {
      signal.throwIfAborted();
      throw refuse('no-answer', errorMessage(error));
    }),
  );
  if (!code) throw refuse('no-answer', "The reply didn't contain any code. Try again, or describe it in more detail.");
  return `${code}\n`;
}

interface Asked {
  system: string;
  text: string;
}

async function askAgent(asked: Asked, signal: AbortSignal): Promise<string> {
  if (!hasDesignation('agents'))
    throw new Error('No agent is available, because the pack that provides agents is turned off or not installed');
  const answered = await untypedAsk(getDesignated('agents'), 'ask', asked, { signal });
  if (!answered.ok) throw new Error(answered.failure.message);
  return String(answered.value);
}

async function askModel(model: string, { system, text }: Asked, signal: AbortSignal): Promise<string> {
  if (!isModelId(model)) throw new Error(`“${model}” isn't a model. Write it as provider:model.`);
  const answer = await services.inference.generateText({ model, instructions: system, prompt: text, abortSignal: signal });
  return answer.text;
}

/** The code alone, for an answer that is a block of Markdown all the same */
const withoutFence = (answer: string) =>
  answer
    .trim()
    .replace(/^```\w*\n?/, '')
    .replace(/\n?```$/, '')
    .trim();

const READING = `query.of('Thread')                  the rows of a type, the oldest first. query.ofTypes(['Thread', 'Flow']): of several
query.ids('Thread-1')               a row by its id. query.ids([a, b]): several, without those that are gone
query.allEntities()                 every row there is
query.of('Thread', { includeTrashed: true })    those in the trash as well, which have trashedAt. The other three take it too

These follow, and what they answer can be narrowed again:
  .where('field', value)            it is the value
  .where('field', { … })            one or more of eq, ne, in: […], gt, gte, lt, lte, startsWith, contains, regex: 'pattern',
                                    isNull: true (it has none), isPresent: true. contains is a part of a text, or an item of a list
  .hasLink({ relKinds: ['parent_of'], dir: 'out', targetId: id })  it has such a link. dir is 'out' unless you say 'in' or 'both',
                                    and without targetId it is to any row. .hasNoLink is the opposite
  .ofType('Thread')
  .filter((row) => …)               a test of the whole row, which reads every row before it
  .out('parent_of', 'Document')     the rows it is linked to. .in('parent_of', 'Document'): the rows linked to it
  .descendants('parent_of')  .ancestors('parent_of')  all that such links lead to, over any number of them
  .orderBy('field', 'desc')  .offset(20)  .limit(20)

One of these comes last, and answers a plain value:
  .all()                            rows of every field. .all(['label', 'status']): of those fields, with their id
  .first()  .first(['label'])       the first row, or null
  .ids()  .count()  .exists()
  .groupCounts('field')             a Map from each value to how many rows have it. .groupBy('field'): to their ids
  .outEdges('parent_of')            the links themselves, { relKind, sourceId, targetId, weight, info }. .inEdges the other way round

get(id)                             every field of a row, or null, in the trash too
getField(id, 'field')
catalog()                           { types: [{ name, count, trashed, fields }], relations }`;

const WRITING = `create('Thread', { topic: 'Example' })     a new row, with every field its type needs. Answers its id. The database gives it
                                           its id, createdAt, updatedAt and, where its type has one, shortCode
upsert('Thread', { id, topic })            the row with that id written, or made when there is none
update(id, { field: value, other: null })  writes those fields. null clears one
link(id, 'parent_of', otherId)             link(id, 'parent_of', otherId, { info, weight }) gives the link something to carry
unlink(id, 'parent_of', otherId)           unlinkAll(id, 'parent_of'): all of a kind that go out from it
trash(id)  restore(id)
destroy(id)                                deletes it for good, with its links`;

function instructionsFor(kind: Kind): string {
  const catalog = readCatalog();
  const examples = examplesOf(kind, catalog).map(({ title, code }) => `// ${title}\n${code}`);
  return [
    `You write JavaScript for the console of a database. Answer with the code and nothing else: no Markdown, no words around it.
It is the body of a function, and what it returns is shown to a person: always return something. Nothing in it waits, so never use await.
${
  kind === 'query'
    ? 'It can only read.'
    : 'It reads and writes, as one transaction: when it throws, nothing it wrote is kept. Look for what is to be changed before changing it.'
}`,
    `# What the database holds\n\n${describeTypes(catalog)}`,
    `# How its rows are linked: each kind of link, and between which types\n\n${describeLinks(catalog)}`,
    `# What the code may call\n\n${READING}${kind === 'transaction' ? `\n\n${WRITING}` : ''}`,
    `# Examples\n\n${examples.join('\n')}`,
  ].join('\n\n');
}

/** How much of a text of the sample is told, and of the sample as a whole */
const TEXT_LENGTH = 60;
const SAMPLE_LENGTH = 200;

/** Each type that has rows: how many, the fields they have, and what one of them looks like */
function describeTypes({ types }: DataCatalog): string {
  const { query } = boundEars();
  const described = types.flatMap(({ name, rows, fields }) => {
    const first = query.of(name, { includeTrashed: true }).first();
    if (!first) return [];
    const { id: _id, entityType: _type, ...row } = first;
    const sample = JSON.stringify(Object.fromEntries(Object.entries(row).map(([field, value]) => [field, sampleOf(value)])));
    return [
      `${name}, ${rows} rows\n  fields: ${fields.join(', ')}\n  one of them: ${sample.length > SAMPLE_LENGTH ? `${sample.slice(0, SAMPLE_LENGTH)}…` : sample}`,
    ];
  });
  return described.join('\n') || 'Nothing yet.';
}

function sampleOf(value: unknown): unknown {
  if (typeof value === 'string') return value.length > TEXT_LENGTH ? `${value.slice(0, TEXT_LENGTH)}…` : value;
  if (Array.isArray(value)) return `[${value.length} items]`;
  return typeof value === 'object' && value !== null ? '{…}' : value;
}

/** How many rows of a type are looked at for what they are linked to */
const LINKED_SAMPLE = 50;

/** The types each kind links, as the first rows of every type show it. A database may have too many links to read them all */
function describeLinks({ types, relations }: DataCatalog): string {
  const { query } = boundEars();
  const samples = types
    .filter(({ rows }) => rows > 0)
    .map(({ name }) => ({ name, rows: query.of(name, { includeTrashed: true }).limit(LINKED_SAMPLE) }));
  const lines = relations.flatMap((kind) => {
    const pairs = samples.flatMap(({ name, rows }) => {
      const [target, source] = [rows.out(kind).ids()[0], rows.in(kind).ids()[0]];
      return [...(target ? [`${name} → ${entityTypeOf(target)}`] : []), ...(source ? [`${entityTypeOf(source)} → ${name}`] : [])];
    });
    return pairs.length > 0 ? [`${kind}: ${[...new Set(pairs)].join(', ')}`] : [];
  });
  return lines.join('\n') || 'They are not.';
}
