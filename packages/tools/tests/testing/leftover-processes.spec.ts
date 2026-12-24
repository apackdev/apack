// What a spec file is failed for leaving running, decided from one listing of every process. Each case adds to one
// listing: a shell (10) that started npm (100), which started vitest (110), which started the worker under test (120)
// and a second worker (130), all in npm's process group.
import { expect, it } from 'vitest';
import type { ListedProcess } from '@apackdev/sdk/progress';
import { leftoversIn } from '../../src/testing/leftover-processes.ts';

const before = 1_000_000;
const during = before + 60_000;

const row = (pid: number, ppid: number, pgid: number, startedAt = during): ListedProcess => ({
  pid,
  ppid,
  pgid,
  startedAt,
  cpuMs: 0,
  state: 'S',
});
const RUN = [
  row(1, 0, 1, before),
  row(10, 1, 10, before),
  row(100, 10, 100, before),
  row(110, 100, 100, before),
  row(120, 110, 100, before + 1_000),
  row(130, 110, 100, before + 1_000),
];
const left = (...more: ListedProcess[]) => leftoversIn([...RUN, ...more], 120).map(({ pid }) => pid);

it('is a process the worker started in a group of its own, and what that one started', () => {
  expect(left(row(200, 120, 200), row(201, 200, 200))).toEqual([200, 201]);
});

// A bundler's service process lives for the worker and ends when the worker's pipe closes
it('is no child still attached to the worker, and is what that child detached', () => {
  expect(left(row(210, 120, 100), row(211, 210, 211))).toEqual([211]);
});

it("is a process in the worker's group that lost its parent since the worker started", () => {
  expect(left(row(220, 1, 100))).toEqual([220]);
  expect(left(row(220, 1, 100, before)), 'one that was there before is the run it is part of').toEqual([]);
});

it("is one that was started in the worker's own second, and not what the run was piped into", () => {
  const second = before + 1_000;
  expect(left(row(220, 1, 100, second), row(221, 10, 100, second))).toEqual([220]);
});

it('is nothing of the run itself, of the worker beside this one, or of anyone else', () => {
  expect(left(row(300, 130, 100), row(301, 130, 301), row(400, 1, 400))).toEqual([]);
});

it('is nothing where the listing has no such worker, which says nothing about it', () => {
  expect(leftoversIn([row(1, 0, 1), row(200, 120, 200)], 120)).toEqual([]);
});
