// What is followed of a surface by its ref, while it comes, changes and goes
import { afterEach, beforeEach, expect, it } from 'vitest';
import { effectScope } from 'vue';
import { state, system } from '@apackdev/state';
import { _useSurfaceData } from '../../src/fe/surface-data.ts';
import { startFeTestRuntime, stopFeTestRuntime } from '../../src/testing/fe-runtime.ts';

const counter = state<{ data: { count: number } }, { type: 'INC' }>()({
  data: { count: 0 },
  on: { INC: (_event, { data }) => ({ data: { count: data.count + 1 } }) },
});

let surfaces: ReturnType<typeof system>;
beforeEach(() => {
  surfaces = system({ side: 'window' });
  startFeTestRuntime({ stateSystem: surfaces });
});
afterEach(() => {
  surfaces.stop();
  stopFeTestRuntime();
});

it('is what the surface has, as long as it runs and the scope lasts', () => {
  const scope = effectScope();
  const count = scope.run(() => _useSurfaceData('mine/counter', (data: { count: number }) => data.count))!;
  const seen = [count.value];
  const look = () => seen.push(count.value);
  const first = surfaces.start('mine/counter', counter);
  look();
  surfaces.send(first, { type: 'INC' });
  look();
  surfaces.stop(first);
  look();
  const second = surfaces.start('mine/counter', counter);
  look();
  scope.stop();
  surfaces.send(second, { type: 'INC' });
  look();
  expect(seen).toEqual([undefined, 0, 1, undefined, 0, 0]);
});
