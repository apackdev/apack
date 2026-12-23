// A pack installed in a spec's data directory, as `apack pack install` leaves one
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { _declarationRevision, PACK_SNAPSHOT_FORMAT, type PackManifest } from '@apackdev/pack-format';
import { installPackFromLocal, PACK_LAYOUT, sealPackBuild } from '@apackdev/host/packs';
import { resolveAppEnvironment } from '@apackdev/sdk/env';

/** Installs the pack `manifest` declares. `registration` is the source of what its code registers beyond its id */
export async function installPack(manifest: PackManifest, registration: string): Promise<void> {
  const source = fs.mkdtempSync(path.join(os.tmpdir(), `${manifest.id}-`));
  const write = (file: string, contents: string) => {
    fs.mkdirSync(path.dirname(path.join(source, file)), { recursive: true });
    fs.writeFileSync(path.join(source, file), contents);
  };
  try {
    const declarationRevision = _declarationRevision(manifest);
    // What a build reads off each system's contract: these take no event of their own
    const systems = Object.entries(manifest.features ?? {}).filter(([, feature]) => feature.system);
    write('apack.json', JSON.stringify(manifest));
    write(
      `dist/${PACK_LAYOUT.snapshot}`,
      JSON.stringify({
        format: PACK_SNAPSHOT_FORMAT,
        manifest,
        declarationRevision,
        types: { entities: {}, relKinds: {}, roles: {} },
        eventContracts: Object.fromEntries(systems.map(([id]) => [id, { system: { incoming: [], outgoing: [] } }])),
        entityDestinations: {},
        facades: {},
      }),
    );
    write(
      `dist/${PACK_LAYOUT.runtimeEntry}`,
      `module.exports = { registration: { ...(${registration}), ...${JSON.stringify({ id: manifest.id, declarationRevision })} } };`,
    );
    // A feature that takes a role has a frontend, which the installer asks for
    write(`dist/${PACK_LAYOUT.feEntry}`, 'export {};');
    sealPackBuild(path.join(source, 'dist'), manifest);
    await installPackFromLocal(source, resolveAppEnvironment().packsDir);
  } finally {
    fs.rmSync(source, { recursive: true, force: true });
  }
}
