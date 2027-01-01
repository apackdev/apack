// What a message calls by a slash and a name, and how an agent is told such a message.
import { describe, expect, it } from 'vitest';
import { calledIn, toldAs } from '#features/agents/be/own-command.ts';

describe('what a message calls', () => {
  it.each([
    ['a name and words', '/tidy the kitchen', { name: 'tidy', words: 'the kitchen' }],
    ['a name alone', '/tidy', { name: 'tidy', words: '' }],
    ['words on more than one line', '/tidy\nthe kitchen\n\nand the hall', { name: 'tidy', words: 'the kitchen\n\nand the hall' }],
    ['the name of one in folders', '/one:two:within it', { name: 'one:two:within', words: 'it' }],
  ])('is %s', (_, text, called) => {
    expect(calledIn(text)).toEqual(called);
  });

  it.each([
    ['a path', '/usr/bin is full'],
    ['a slash alone', '/ is where all of it is'],
    ['a name further on', 'Say what /tidy does'],
    ['nothing at all', ''],
  ])('is nothing where it is %s', (_, text) => {
    expect(calledIn(text)).toBeUndefined();
  });
});

it('is told sign by sign as it was typed, where it calls something, and otherwise in its Markdown', () => {
  expect(toldAs('/tidy \\*.ts and a\\_b')).toBe('/tidy *.ts and a_b');
  expect(toldAs('Tidy \\*.ts')).toBe('Tidy \\*.ts');
  // What stands in code is what was typed
  expect(toldAs('/tidy `a\\|b` and \\*.ts')).toBe('/tidy `a\\|b` and *.ts');
  const block = '/tidy this:\n\n```sh\nfind . -name \\*.log -exec rm {} \\;\n```';
  expect(toldAs(block)).toBe(block);
});
