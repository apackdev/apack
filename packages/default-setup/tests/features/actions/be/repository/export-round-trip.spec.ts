import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { actionCommands, actionQueries } from '../../../../../src/features/actions/be/repository/index.ts';
import { promptCommands, promptQueries } from '../../../../../src/features/prompts/be/repository/index.ts';
import { resetTestData } from '@apackdev/sdk/testing';
import { exportActions } from '#features/actions/be/repository/export-actions.ts';
import { exportPrompts } from '#features/prompts/be/repository/export-prompts.ts';
import { actionFixtures } from '../../../../_support/action-fixtures.ts';
import { promptFixtures } from '../../../../_support/prompt-fixtures.ts';

/**
 * Exporting actions and exporting prompts are one routine over two entity types: the same file written,
 * the same internal fields stripped, the same round trip back in. Only the entity's own portable fields
 * differ, so those are the parameter and everything else is asserted once.
 */
type Row = Record<string, unknown>;

interface ExportCase {
  name: string;
  /** The export, with its count read off whatever the result names it */
  run: (dir: string) => { filePath: string; count: number };
  fixtures: readonly Row[];
  apply: () => void;
  create: (item: Row) => void;
  all: () => readonly Row[];
  file: RegExp;
  /** Fields every fixture carries, and fields only some do */
  portable: readonly string[];
  optional: readonly string[];
}

const CASES: ExportCase[] = [
  {
    name: 'actions',
    run: (dir) => {
      const result = exportActions(dir);
      return { filePath: result.filePath, count: result.actionCount };
    },
    fixtures: actionFixtures as unknown as readonly Row[],
    apply: () => {
      for (const fixture of actionFixtures) actionCommands.create(fixture);
    },
    create: (item) => {
      actionCommands.create(item as unknown as Parameters<typeof actionCommands.create>[0]);
    },
    all: () => actionQueries.all() as unknown as readonly Row[],
    file: /exported-actions\.json$/,
    portable: ['label', 'actionFn', 'input'],
    optional: ['description', 'category', 'output'],
  },
  {
    name: 'prompts',
    run: (dir) => {
      const result = exportPrompts(dir);
      return { filePath: result.filePath, count: result.promptCount };
    },
    fixtures: promptFixtures as unknown as readonly Row[],
    apply: () => {
      for (const fixture of promptFixtures) promptCommands.create(fixture);
    },
    create: (item) => {
      promptCommands.create(item as unknown as Parameters<typeof promptCommands.create>[0]);
    },
    all: () => promptQueries.all() as unknown as readonly Row[],
    file: /exported-prompts\.json$/,
    portable: ['label', 'templateFn', 'inputs'],
    optional: ['description', 'category', 'outputSchema'],
  },
];

let tmpDir: string;

beforeEach(() => {
  resetTestData();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'export-'));
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe.each(CASES)('exporting $name', (testCase) => {
  const read = (filePath: string): Row[] => JSON.parse(fs.readFileSync(filePath, 'utf-8'));

  it('writes every written row, and none when there are none', () => {
    const empty = testCase.run(tmpDir);
    expect(read(empty.filePath)).toEqual([]);
    expect(empty.count).toBe(0);

    testCase.apply();
    const written = testCase.run(tmpDir);
    expect(read(written.filePath)).toHaveLength(testCase.fixtures.length);
    expect(written.count).toBe(testCase.fixtures.length);
    expect(written.filePath).toMatch(testCase.file);
  });

  it('strips internal fields', () => {
    testCase.apply();
    for (const item of read(testCase.run(tmpDir).filePath)) {
      for (const field of ['id', 'entityType', 'createdAt', 'updatedAt', 'trashedAt']) {
        expect(item).not.toHaveProperty(field);
      }
    }
  });

  it('preserves portable fields', () => {
    testCase.apply();
    const exported = read(testCase.run(tmpDir).filePath);

    testCase.fixtures.forEach((fixture, index) => {
      const item = exported[index]!;
      for (const field of testCase.portable) expect(item[field], field).toEqual(fixture[field]);
      for (const field of testCase.optional) if (fixture[field]) expect(item[field], field).toEqual(fixture[field]);
    });
  });

  it('creates the directory when it does not exist', () => {
    testCase.apply();
    expect(fs.existsSync(testCase.run(path.join(tmpDir, 'a', 'b', 'c')).filePath)).toBe(true);
  });

  it('round-trips: re-importing what it wrote gives the portable fields back', () => {
    testCase.apply();
    const { filePath } = testCase.run(tmpDir);

    resetTestData();
    for (const item of read(filePath)) testCase.create(item);

    const all = testCase.all();
    expect(all).toHaveLength(testCase.fixtures.length);
    testCase.fixtures.forEach((fixture, index) => {
      for (const field of testCase.portable) expect(all[index]![field], field).toEqual(fixture[field]);
    });
  });
});
