import { bool, choice, json, list, nullable, number, object, optional, paramsSchema, text } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import { fitParams, labelOf, paramsOf, problemWithName, schemaOf, withKind } from '#features/scripts/model/params.ts';

const takes = paramsSchema({
  title: text(),
  body: text({ default: 'Nothing to say' }),
  copies: number({ default: 1, min: 1, max: 9 }),
  loud: optional(bool()),
  how: choice({ options: { fast: 'Fast', slow: 'Slow' }, default: 'slow', label: 'Pace' }),
  tags: list(text(), { default: [] }),
  icon: nullable(text()),
  more: json<unknown>({ default: null }),
  place: optional(object({ x: number() })),
});

describe('what a script is run with', () => {
  it('is what was given, and the defaults of the rest', () => {
    expect(fitParams(takes, { title: 'Hi', loud: false, place: null })).toEqual({
      title: 'Hi',
      body: 'Nothing to say',
      copies: 1,
      loud: false,
      how: 'slow',
      tags: [],
      icon: null,
      more: null,
    });
  });

  it('is of the kind each param says, where what was typed says it', () => {
    const fitted = fitParams(takes, { title: 5, copies: ' 3 ', loud: 'true', how: 'fast', icon: 'x', place: { x: 1 } });
    expect(fitted).toMatchObject({ title: '5', copies: 3, loud: true, how: 'fast', place: { x: 1 } });
  });

  it('never shares a default between two runs', () => {
    const first = fitParams(takes, { title: 'a' });
    (first.tags as string[]).push('changed');
    expect(fitParams(takes, { title: 'b' }).tags).toEqual([]);
  });

  it('is refused with everything that is wrong with it', () => {
    const wrong = { copies: 'many', loud: 'maybe', how: 'steady', tags: 'a', place: 'here' };
    expect(() => fitParams(takes, wrong)).toThrow(
      '"Title" is required. "Copies" must be a number, not "many". "Loud" must be yes or no, not "maybe". '
        + '"Pace" must be one of fast, slow, not "steady". "Tags" must be a list, not "a". "Place" must be an object, not "here"',
    );
    expect(() => fitParams(takes, { title: 'a', copies: 0 })).toThrow('"Copies" must be a number of at least 1, not 0');
    expect(() => fitParams(takes, { title: 'a', copies: 10 })).toThrow('at most 9');
  });
});

describe('the params of a script of one’s own', () => {
  it('are the same after they were read as a list', () => {
    expect(schemaOf(paramsOf(takes))).toEqual(takes);
    expect(paramsOf(takes).map(({ name, kind, isRequired }) => `${name} ${kind}${isRequired ? '!' : ''}`)).toEqual([
      'title text!',
      'body text',
      'copies number',
      'loud switch',
      'how choice',
      'tags list',
      'icon text!',
      'more any',
      'place object',
    ]);
  });

  it('keep their words when they become another kind, and nothing of the old one', () => {
    const [param] = paramsOf(paramsSchema({ how: choice({ options: ['a'], default: 'a', label: 'How', help: 'Which way' }) }));
    expect(withKind(param!, 'number')).toEqual({
      name: 'how',
      kind: 'number',
      isRequired: false,
      schema: { type: 'number', title: 'How', description: 'Which way' },
    });
    expect(paramsOf(schemaOf([withKind(param!, 'long')]))[0]!.kind).toBe('long');
  });

  it('have names a script can write after `params.`', () => {
    expect(problemWithName('count', ['other'])).toBeUndefined();
    expect(problemWithName('count', ['count'])).toBe('This name is already used');
    for (const name of ['', '2nd', 'two words', 'a-b']) expect(problemWithName(name, [])).toMatch(/^Use only letters/);
  });

  it('are called what whoever wrote the script calls them, or else by their name in words', () => {
    expect([labelOf('maxTokens', { title: 'Longest answer' }), labelOf('maxTokens', {})]).toEqual(['Longest answer', 'Max tokens']);
  });
});
