// What a person types to find something, in the logs and among the rows.
import { describe, expect, it } from 'vitest';
import { filterMatches, parseFilter, passesFilter } from '../../../src/features/developer/filter.ts';

const FIELDS = ['source', 'level', 'displayName'];

/** Whether `text` finds a line that says `message` and has these fields */
function finds(text: string, message: string, fields: Record<string, string> = {}): boolean {
  return passesFilter(parseFilter(text, FIELDS), (field) =>
    (field === undefined ? [message, ...Object.values(fields)].join(' ') : (fields[field] ?? '')).toLowerCase(),
  );
}

describe('a filter', () => {
  it.each([
    ['', 'anything', true],
    ['   ', 'anything', true],
    ['flow', 'The Flow ended', true],
    ['flow ended', 'The flow has ended', true],
    ['flow started', 'The flow has ended', false],
    ['-debug', 'an info line', true],
    ['-debug', 'a debug line', false],
    ['flow -ended', 'The flow has ended', false],
    ['flows|threads', 'from threads', true],
    ['flows|threads', 'from pages', false],
    ['-flows|threads', 'from threads', false],
    ['"not found"', 'the row was not found', true],
    ['"not found"', 'found, but not here', false],
    ['-"not found"', 'the row was not found', false],
    ['"not found"|missing', 'a missing row', true],
  ])('%j on %j: %j', (text, message, expected) => {
    expect(finds(text, message)).toBe(expected);
  });

  it('looks in one field when the word before the colon names one', () => {
    expect(finds('source:flows', 'started', { source: 'default-setup/flows' })).toBe(true);
    expect(finds('source:flows', 'the flows started', { source: 'host/packs' })).toBe(false);
    expect(finds('-source:flows|packs', 'started', { source: 'host/packs' })).toBe(false);
    expect(finds('displayname:"two words"', 'x', { displayName: 'Has two words' })).toBe(true);
  });

  it('takes a colon after any other word as part of it', () => {
    expect(finds('12:30', 'at 12:30 sharp')).toBe(true);
    expect(finds('action:build', 'from action:build')).toBe(true);
    expect(finds('action:build', 'build of an action')).toBe(false);
  });

  // So the list doesn't go empty between two keys
  it.each(['-', '"', 'source:', '|', '-source:'])('asks for nothing while %j is all there is', (text) => {
    expect(finds(text, 'anything', { source: 'flows' })).toBe(true);
  });

  it('takes a quote that is still open up to the end', () => {
    expect(finds('"not fou', 'the row was not found')).toBe(true);
  });
});

describe('the parts of a text a filter matches', () => {
  const matched = (filter: string, text: string, field?: string) =>
    filterMatches(parseFilter(filter, FIELDS), text, field).map(([from, to]) => text.slice(from, to));

  it('are the words asked for, however they are written, and never what is left out', () => {
    expect(matched('flow -ended', 'Flow ended, flow started')).toEqual(['Flow', 'flow']);
    expect(matched('a.b|c+', 'a.b axb C+')).toEqual(['a.b', 'C+']);
    expect(matched('-flow', 'flow')).toEqual([]);
    expect(matched('', 'flow')).toEqual([]);
  });

  it('are the longest word where one is inside another', () => {
    expect(matched('no note', 'a note, no more')).toEqual(['note', 'no']);
  });

  it('are those of a field only in that field', () => {
    expect(matched('source:flows error', 'flows error')).toEqual(['error']);
    expect(matched('source:flows error', 'flows error', 'source')).toEqual(['flows', 'error']);
  });
});
