import { expect, it } from 'vitest';
import { STORAGE_CASES, STORAGE_WORK_VERSION, storageDifferences, storageWork } from '../../../scripts/lib/storage-work.ts';

function fixture() {
  return [...STORAGE_CASES].map(([name, metrics]) => ({ [name]: Object.fromEntries(metrics.map(key => [key, 0])) }));
}

it('compares matching workloads in fixture order, independently of worker completion order', () => {
  const previous = { version: STORAGE_WORK_VERSION, work: storageWork(fixture()) };
  const work = storageWork(fixture().reverse());
  expect(storageDifferences(previous, work)).toEqual([]);
  work['tools.append-50']!.priorEntryIds = 1225;
  work['direct.page-1']!.readCalls = 2;
  expect(storageDifferences(previous, work)).toEqual([
    'direct.page-1.readCalls  0 → 2',
    'tools.append-50.priorEntryIds  0 → 1225',
  ]);
  expect(() => storageDifferences({ ...previous, version: -1 }, work)).toThrow('versions differ');
  delete previous.work['chat.open']!.deliveries;
  expect(() => storageDifferences(previous, work)).toThrow('chat.open.deliveries');
});

it('refuses partial, duplicate and unknown measurements', () => {
  const all = fixture();
  expect(() => storageWork(all.slice(1))).toThrow('Missing storage workloads');
  expect(() => storageWork([...all, all[0]!])).toThrow('Duplicate storage workload');
  expect(() => storageWork([...all, { mystery: {} }])).toThrow('Unexpected storage workload');
  expect(() => storageWork([{ 'direct.page-1': { readCalls: 0, readOps: 0, extra: 1 } }])).toThrow('Unexpected counter');
});

it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('refuses an invalid count of %s', readOps => {
  expect(() => storageWork([{ 'direct.page-1': { readCalls: 0, readOps } }])).toThrow('direct.page-1.readOps');
});
