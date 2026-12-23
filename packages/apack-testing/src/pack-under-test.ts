// The pack a test file is about, as the harness registers it.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { bindPack } from '@apackdev/host/packs';
import { settingsDeclarationDiagnostics } from '@apackdev/host/settings';
import { describeImportedPack, GENERATED_EVENT_CONTRACTS_FILE, resolveContentSources, type PackConfig } from '@apackdev/pack-build';
import { _declarationRevision, ManifestSchema, PACK_FILE, type PackManifest, type PackSnapshot } from '@apackdev/pack-format';
import type { Pack } from '@apackdev/sdk/define';
import { _parseEventContracts, type ContentRuntime, type PackEventContracts, type PackRegistration } from '@apackdev/sdk/framework';

export interface PackUnderTest {
  readonly manifest: PackManifest;
  readonly declarationRevision: string;
  /** Where the app would look for what its build made */
  readonly dir: string;
  readonly content: PackConfig;
  readonly eventContracts?: Readonly<PackEventContracts>;
  /** Where the pages it ships are in its sources */
  readonly documents?: string;
  /** Without one the pack is declared by an `apack.json`, whose build says it */
  readonly entityDestinations?: PackSnapshot['entityDestinations'];
  readonly registration?: PackRegistration;
}

/** The pack its `pack.ts` exports. Everything it has is registered, and nothing of it has to be built */
export function definedPack(packDir: string, pack: Pack): PackUnderTest {
  const { manifest, documents, ...described } = describeImportedPack(packDir, pack);
  assertValid(manifest, PACK_FILE);
  const declarationRevision = _declarationRevision(manifest);
  const registration = bindPack(manifest.definition!, pack, declarationRevision);
  return {
    manifest,
    ...described,
    ...(documents && { documents: path.join(packDir, documents) }),
    declarationRevision,
    registration,
    dir: path.join(packDir, 'dist'),
  };
}

/** The pack an `apack.json` declares, by what its build generated */
export function declaredPack(
  packDir: string,
  { contentRuntime, registration }: { contentRuntime: ContentRuntime; registration?: PackRegistration },
): PackUnderTest {
  const manifest = assertValid(JSON.parse(fs.readFileSync(path.join(packDir, 'apack.json'), 'utf-8')), 'apack.json');
  const declarationRevision = _declarationRevision(manifest);
  const generated = registration ? [contentRuntime, registration] : [contentRuntime];
  if (generated.some((module) => module.id !== manifest.id || module.declarationRevision !== declarationRevision)) {
    throw new Error(`Pack "${manifest.id}" generated declarations are stale. Run apack pack build --codegen before testing.`);
  }
  return {
    manifest,
    declarationRevision,
    dir: packDir,
    content: { name: manifest.id, sources: resolveContentSources(manifest, packDir) },
    registration,
    // The source entry and this data are one codegen output; runtime tests need no compiled app bundle.
    ...(registration && {
      eventContracts: _parseEventContracts(
        JSON.parse(fs.readFileSync(path.join(packDir, GENERATED_EVENT_CONTRACTS_FILE), 'utf8')),
        manifest.features,
      ),
    }),
  };
}

/** The manifest, or an error naming what the app would refuse it for. `file` is the one its author wrote it in */
function assertValid(raw: unknown, file: string): PackManifest {
  const parsed = ManifestSchema.safeParse(raw);
  const problems = parsed.success ? settingsDeclarationDiagnostics(parsed.data, { source: file }) : parsed.error.issues;
  if (!parsed.success || problems.length > 0) {
    throw new Error(`Invalid ${file}: ${problems.map(({ message }) => message).join('; ')}`);
  }
  return parsed.data;
}
