import { describe, expect, it } from 'vitest';
import { formatPath, parsePath, readPath, type FlowData } from '#features/flows/model/paths.ts';
import { inShort, pathsIn, resolveParams, resolveValue } from '#features/flows/model/values.ts';

const data: FlowData = {
  event: { title: 'Broken build', tags: ['ci', 'red'], count: 3, none: null, by: { 'first name': 'Ada' }, off: false },
  steps: { 'ask': { text: 'Fixed', output: { urgent: true } }, 'ask-2': { text: 'Again' } },
  last: ['x', 'y'],
  flow: { id: 'my/flow', label: 'My flow' },
};

describe('a path', () => {
  it.each([
    ['$.event.title', 'Broken build'],
    ['$.event.tags[1]', 'red'],
    ['$.event.by["first name"]', 'Ada'],
    ['$.steps.ask-2.text', 'Again'],
    ['$.steps.ask.output.urgent', true],
    ['$.last[0]', 'x'],
    ['$.last.length', 2],
    ['$.flow.id', 'my/flow'],
    ['$.event.nothing.at.all', undefined],
    ['$.event.none.more', undefined],
  ])('%s leads to a value', (text, value) => {
    const keys = parsePath(text)!;
    expect(readPath(data, keys)).toBe(value);
    expect(formatPath(keys)).toBe(text);
  });

  it('never leads to what every object has', () => {
    expect(readPath(data, parsePath('$.event.constructor')!)).toBeUndefined();
    expect(readPath(data, parsePath('$.event.__proto__')!)).toBeUndefined();
    expect(readPath(data, parsePath('$.event.title.toUpperCase')!)).toBeUndefined();
  });

  it.each(['$', '$.', '$.evnt.title', '$.event.', '$.event..title', '$.event[x]', '$.event.a b', 'event.title', '$.50'])(
    '%s is none',
    (text) => expect(parsePath(text)).toBeUndefined(),
  );
});

describe('a value', () => {
  it('that is a path is what the path leads to, with or without braces', () => {
    expect(resolveValue('$.event.tags', data)).toEqual(['ci', 'red']);
    expect(resolveValue(' {{ $.event.count }} ', data)).toBe(3);
    expect(resolveValue('{{$.event.off}}', data)).toBe(false);
  });

  it('is a text with what its paths lead to written into it', () => {
    expect(resolveValue('{{ $.event.title }}: {{ $.event.count }} times{{ $.event.none }}', data)).toBe('Broken build: 3 times');
    expect(resolveValue('Tags {{ $.event.tags }}', data)).toBe('Tags [\n  "ci",\n  "red"\n]');
  });

  it('stays as it was typed when it only looks like one', () => {
    for (const text of ['$.50 each', '$5', '{{ name }}', '{{ $.evnt.title }} is gone', 'costs $.event']) {
      expect(resolveValue(text, data)).toBe(text);
    }
  });

  it('is read however deep it is in a list or an object', () => {
    expect(resolveValue({ a: ['$.event.count', { b: 'By {{ $.event.by["first name"] }}' }], c: 4 }, data)).toEqual({
      a: [3, { b: 'By Ada' }],
      c: 4,
    });
  });

  it('may be data that holds a dollar sign', () => {
    const odd = { ...data, event: { price: "$& and $'" } };
    expect(resolveValue('It costs {{ $.event.price }}', odd)).toBe("It costs $& and $'");
  });
});

it('a value in short is one line, with each path by the name it ends on', () => {
  expect(inShort('Hello {{ $.event.title }},\n\n  and {{$.steps.ask.text}}')).toBe('Hello {title}, and {text}');
  expect(inShort(' $.event.by["first name"] ')).toBe('{first name}');
  expect(inShort({ to: ['$.event.by', 5], body: 'As {{ $.last }}' })).toBe('to: [ "{by}", 5 ], body: As {last}');
  expect([inShort(['bug', '$.event.tag']), inShort([]), inShort({})]).toEqual(['bug, {tag}', '', '']);
  expect([inShort(undefined), inShort(null), inShort(false), inShort('$5 each')]).toEqual(['', '', 'false', '$5 each']);
});

describe('the params of a step', () => {
  it('are left out where nothing is found, or are their fallback', () => {
    const params = { title: '$.event.title', body: '$.event.body', by: '$.event.none', to: '$.event.to' };
    expect(resolveParams({ params, fallbacks: { body: 'No text', by: '$.flow.label' } }, data)).toEqual({
      title: 'Broken build',
      body: 'No text',
      by: 'My flow',
    });
  });

  it('keep what is false, zero or empty', () => {
    const params = { a: false, b: 0, c: '', d: '$.event.off' };
    expect(resolveParams({ params, fallbacks: { a: true, b: 1, c: 'x', d: true } }, data)).toEqual({ a: false, b: 0, c: '', d: false });
  });
});

it('the paths in a value are found wherever they are, a mistaken one too', () => {
  const value = { a: '$.event.title', b: ['Hi {{ $.steps.ask.text }} {{ $.last }}', '$.evnt.x'], c: '$5 and $.50' };
  expect(pathsIn(value)).toEqual(['$.event.title', '$.steps.ask.text', '$.last', '$.evnt.x']);
});
