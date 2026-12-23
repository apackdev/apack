// A library exported and imported again is the library it was: each document comes back as what it is, so a list of slash
// commands is still one.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { commandsFromDocuments } from '@apackdev/sdk/commands';
import { resetTestData } from '@apackdev/testing/harness';
import { repository } from '#generated/repository.ts';
import { exportLibrary } from '#features/library/be/export-library.ts';
import { importLibrary } from '#features/library/be/import-library.ts';
import type { EARS } from '#generated/ears.ts';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'library-export-'));
afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

/** What each document of the library is, by its name */
const types = () => Object.fromEntries(repository.libraryQueries.getDocuments().map((each) => [each.name, each.documentType]));

it.each(['json', 'markdown'] as const)('brings each document back as what it is, through %s', (format) => {
  const commands = [{ type: 'field' as const, fields: [{ key: 'deploy', value: 'Ship it' }] }];
  const folder = repository.libraryCommands.createCollection('Mine').id as EARS.EntityId;
  repository.libraryCommands.createDocument('At the root', commands, ['own'], undefined, undefined, undefined, 'commands');
  repository.libraryCommands.createDocument('In a folder', [], [], folder, undefined, undefined, 'my "own" type');
  repository.libraryCommands.createDocument('Plain', [{ type: 'markdown', text: 'type: not this' }], [], folder);
  const before = types();

  exportLibrary(directory, format);
  resetTestData();
  expect(types()).toEqual({});
  const [exported] = fs.readdirSync(directory);
  expect(importLibrary(path.join(directory, exported))).toMatchObject({ created: 4, errors: [] });

  expect(types()).toEqual(before);
  expect(commandsFromDocuments()).toEqual([{ name: 'deploy', placeholder: 'Ship it' }]);
});
