// What the host says of a database whose last write a crash had cut short. A process that ends midway through a write is what
// makes one, so the report of the open is stood in for; everything else is a real database on disk
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EarsDatabase } from '@elmdb/ears';
import { openRunHistory } from '../../src/database/open.ts';
import { removeTempDirs, tempDir } from './fixtures.ts';

const fake = vi.hoisted(() => ({ restored: undefined as { sequence: number } | undefined, warnings: [] as string[] }));

vi.mock('@elmdb/ears/database', async (importOriginal) => {
  const real = await importOriginal<typeof import('@elmdb/ears/database')>();
  return {
    ...real,
    openDatabase: (options: Parameters<typeof real.openDatabase>[0]): EarsDatabase =>
      new Proxy(real.openDatabase(options), {
        get(target, key) {
          if (key === 'openReport' && fake.restored) return { ...target.openReport, restored: fake.restored };
          const value: unknown = Reflect.get(target, key, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      }),
  };
});

vi.mock('@apackdev/sdk/events', async (importOriginal) => {
  const real = await importOriginal<typeof import('@apackdev/sdk/events')>();
  return {
    ...real,
    createLogger: (source?: string, options?: Parameters<typeof real.createLogger>[1]) =>
      source === 'database'
        ? { debug() {}, info() {}, warn: (message: string) => fake.warnings.push(message), error() {} }
        : real.createLogger(source, options),
  };
});

beforeEach(() => Object.assign(fake, { restored: undefined, warnings: [] }));
afterEach(removeTempDirs);

it('says which commit is the last there, by whichever open finds it', () => {
  const dir = path.join(tempDir('cut-short-'), 'run-history');
  openRunHistory(dir).close();
  expect(fake.warnings).toEqual([]);

  fake.restored = { sequence: 41 };
  openRunHistory(dir).close();
  openRunHistory(dir, { readOnly: true }).close();
  const said = `The database at ${dir} is as commit 41 left it: a crash cut the write after that one short`;
  expect(fake.warnings).toEqual([said, said]);
});
