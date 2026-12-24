// The connection that what is being handled came on: there while it is handled, and at no other time
import { expect, it } from 'vitest';
import { _serveClient, currentClient } from '../../src/events/index.ts';

it('is the one whose message is being handled, and nothing before or after', () => {
  expect(currentClient()).toBeUndefined();
  expect(_serveClient('window-1', currentClient)).toBe('window-1');
  expect(currentClient()).toBeUndefined();
});

it('is the inner one while a message is handled inside another, and nothing when no window sent that one', () => {
  _serveClient('window-1', () => {
    expect(_serveClient('window-2', currentClient)).toBe('window-2');
    expect(_serveClient(undefined, currentClient)).toBeUndefined();
    expect(() =>
      _serveClient('window-2', () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(currentClient()).toBe('window-1');
  });
});
