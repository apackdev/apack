// commandSucceeded: the one question to ask before acting on a command having succeeded. It answers yes
// for an exit status of zero that a mark carrying the session's key reported, and for nothing else — in
// particular not for a status of zero that was only claimed, which is what a forged marker produces.
import { describe, expect, it } from 'vitest';
import { commandSucceeded, type CommandOutcome } from '../../src/services/index.ts';

describe('whether a command is known to have succeeded', () => {
  it('is yes for an exit of zero', () => {
    expect(commandSucceeded({ outcome: { kind: 'exited', code: 0 } })).toBe(true);
  });

  it('is no for every other way a command can stand, a claim of zero among them', () => {
    const others: CommandOutcome[] = [
      { kind: 'claimed', code: 0 },
      { kind: 'claimed', code: 1 },
      { kind: 'claimed', code: null },
      { kind: 'exited', code: 1 },
      { kind: 'exited', code: -1 },
      { kind: 'unknown', reason: 'noStatus' },
      { kind: 'unknown', reason: 'superseded' },
      { kind: 'unknown', reason: 'sessionEnded' },
      { kind: 'running' },
    ];
    for (const outcome of others) expect(commandSucceeded({ outcome }), JSON.stringify(outcome)).toBe(false);
  });
});
