// The console's code from a request in words. It is written by the agent that gives short answers, whichever pack has one
// (the role `agents`), or by a model the request names, and told what this database holds and what the console's code may call.
import { getDesignated, hasDesignation } from '@apackdev/sdk/designations';
import { boundEars } from '@apackdev/sdk/ears';
import { untypedAsk } from '@apackdev/sdk/events';
import type { CommandScope } from '@apackdev/sdk/framework';
import { isModelId } from '@apackdev/sdk/models';
import { services } from '@apackdev/sdk/services';
import { errorMessage } from '@apackdev/sdk/utils/pure';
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

const READING = `query('Thread')                    the rows of a type, the oldest first. query(['Thread', 'Flow']): of several
query.ids('Thread-1')              a row by its id. query.ids([a, b]): several, without those that are gone
query.all()                        every row there is
query.trashed('Thread')            those in the trash. query.withTrashed('Thread'): those as well

These follow, and what they answer can be narrowed again:
  .where('field', value)           it is the value, or a list that has it
  .where('field', (value) => …)    a test of the whole value
  .has('field')  .lacks('field')  .ofType('Thread')  .withRole('pinned')  .within(ids)
  .linkedTo('contains', id)        it has that link to id. Without an id: to anything
  .linkedFrom('contains', id)      id has that link to it. .unlinkedTo and .unlinkedFrom are the opposites
  .out('contains', 'Message')      the rows it is linked to. .in('contains', 'Thread'): the rows linked to it
  .orderBy('field', 'desc')  .reverse()  .distinct('field')  .limit(20)

One of these comes last, and answers a plain value:
  .pick(['label', 'status'])       rows of those fields, with their id
  .pickAll()                       rows of every field
  .pickOne(['label'])              the first, or null
  .ids()  .first()  .last()  .count()  .exists()
  .outEdges('contains')            the links themselves, { id, kind, source, target, info }. .inEdges the other way round
  .map((id) => …)                  over the ids, never over rows

getRow(id)                         every field of a row, or undefined
getAttr(id, 'field')  getRoles(id)
findRelations({ source, target, kind })    the links by any of these
catalog()                          { types: [{ name, count, fields }], relations: [{ kind, count }], roles }`;

const WRITING = `create('Thread', { topic: 'Example' })     a new row, with every field its type needs. The database gives it its id,
                                           createdAt, updatedAt and, where its type has one, shortCode
upsert('Thread', { id, topic })            the row with that id written, or made when there is none
write(id)                                  a row there is

These follow each of the three, one after another:
  .set('field', value)  .setMany({ … })  .delete('field')  .merge('object', { … })
  .append('list', item)  .removeAt('list', index)  .removeValue('list', item)
  .link('contains', otherId)  .link('contains', otherId, { info })  .unlink('contains', otherId)  .unlinkAll()
  .grant('pinned')  .revoke('pinned')  .grantExclusive('pinned', idsThatHaveIt)
  .trash()  .restore()
  .id()                                    its id, and nothing after it
  .destroy()                               deletes it for good, and nothing after it
removeRelation(linkId)`;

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
    `# How its rows are linked: each kind of link, how many there are, and between which types\n\n${describeLinks(catalog)}`,
    `# What the code may call\n\n${READING}${kind === 'transaction' ? `\n\n${WRITING}` : ''}`,
    `# Examples\n\n${examples.join('\n')}`,
  ].join('\n\n');
}

/** How much of a text of the sample is told, and of the sample as a whole */
const TEXT_LENGTH = 60;
const SAMPLE_LENGTH = 200;

/** Each type that has rows: how many, the fields they have, and what one of them looks like */
function describeTypes({ types }: DataCatalog): string {
  const { query, getRow } = boundEars();
  const described = types.flatMap(({ name, rows, fields }) => {
    const first = query.withTrashed(name).first();
    if (!first) return [];
    const { id: _id, entityType: _type, ...row } = getRow(first)!;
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
  const typeOf = (id: string) => id.slice(0, id.indexOf('-'));
  const samples = types.filter(({ rows }) => rows > 0).map(({ name }) => ({ name, rows: query.withTrashed(name).limit(LINKED_SAMPLE) }));
  const lines = relations
    .filter(({ count }) => count > 0)
    .map(({ kind, count }) => {
      const pairs = samples.flatMap(({ name, rows }) => {
        const [target, source] = [rows.out(kind).first(), rows.in(kind).first()];
        return [...(target ? [`${name} → ${typeOf(target)}`] : []), ...(source ? [`${typeOf(source)} → ${name}`] : [])];
      });
      return `${kind} (${count})${pairs.length > 0 ? `: ${[...new Set(pairs)].join(', ')}` : ''}`;
    });
  return lines.join('\n') || 'They are not.';
}
