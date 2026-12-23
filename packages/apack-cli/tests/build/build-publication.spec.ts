import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { _declarationRevision, PACK_SNAPSHOT_FORMAT } from '@apackdev/pack-format';
import { PACK_LAYOUT, readPackBuild, sealPackBuild } from '@apackdev/host/packs';
import { packInputHashes } from '@apackdev/host/build/pack-inputs';
import { buildStagingDir, publishPackBuild, readPackBuildCandidate } from '../../src/build/build-publication.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-publication-'));
  roots.push(root);
  const manifest = { id: 'publication', name: 'Publication', version: '1.0.0' };
  fs.writeFileSync(path.join(root, 'apack.json'), JSON.stringify(manifest));
  const staged = buildStagingDir(root);
  fs.mkdirSync(path.join(staged, PACK_LAYOUT.runtimeDir), { recursive: true });
  fs.writeFileSync(path.join(staged, PACK_LAYOUT.runtimeEntry), 'module.exports = {};');
  fs.mkdirSync(path.dirname(path.join(staged, PACK_LAYOUT.snapshot)), { recursive: true });
  fs.writeFileSync(
    path.join(staged, PACK_LAYOUT.snapshot),
    JSON.stringify({
      manifest,
      format: PACK_SNAPSHOT_FORMAT,
      declarationRevision: _declarationRevision(manifest),
      types: { entities: {}, relKinds: {}, roles: {} },
      entityDestinations: {},
      facades: {},
    }),
  );
  sealPackBuild(staged, manifest);
  fs.mkdirSync(path.join(root, 'dist'));
  fs.writeFileSync(path.join(root, 'dist/incumbent'), 'ACCEPTED');
  return { root, staged, manifest, candidate: { inputs: packInputHashes(root), revision: readPackBuild(staged).revision } };
}

it('publishes the exact sealed candidate', () => {
  const { root, staged, candidate } = fixture();
  publishPackBuild(root, candidate);
  expect(readPackBuild(path.join(root, 'dist')).revision).toBe(candidate.revision);
  expect(fs.existsSync(staged)).toBe(false);
});

it.each(['source', 'output', 'resealed output'] as const)('retains the incumbent after a late change to %s', (changed) => {
  const { root, staged, manifest, candidate } = fixture();
  if (changed === 'source') fs.writeFileSync(path.join(root, 'new-input.json'), '{}');
  else {
    fs.writeFileSync(path.join(staged, PACK_LAYOUT.runtimeEntry), 'module.exports = { changed: true };');
    if (changed === 'resealed output') sealPackBuild(staged, manifest);
  }
  expect(() => publishPackBuild(root, candidate)).toThrow(
    changed === 'source' ? 'Pack inputs changed before publication: new-input.json.' : undefined,
  );
  expect(fs.readFileSync(path.join(root, 'dist/incumbent'), 'utf8')).toBe('ACCEPTED');
});

describe('a candidate that changed nothing', () => {
  /** The staged build already placed, as an earlier build left it */
  const built = () => {
    const { root, staged, manifest, candidate } = fixture();
    const dist = path.join(root, 'dist');
    fs.rmSync(dist, { recursive: true });
    fs.renameSync(staged, dist);
    return { root, dist, manifest, candidate: { ...candidate, unchanged: true as const } };
  };

  it('leaves dist where it is', () => {
    const { root, dist, candidate } = built();
    const before = fs.statSync(dist).ino;
    publishPackBuild(root, candidate);
    expect(fs.statSync(dist).ino).toBe(before);
  });

  it('refuses when a source or the build moved while it was checked', () => {
    const edited = built();
    fs.writeFileSync(path.join(edited.root, 'new-input.json'), '{}');
    expect(() => publishPackBuild(edited.root, edited.candidate)).toThrow('Pack inputs changed before publication: new-input.json.');
    const replaced = built();
    fs.writeFileSync(path.join(replaced.dist, PACK_LAYOUT.runtimeEntry), 'module.exports = { changed: true };');
    sealPackBuild(replaced.dist, replaced.manifest);
    expect(() => publishPackBuild(replaced.root, replaced.candidate)).toThrow('The build changed while its inputs were checked');
  });
});

it('takes a candidate from its worker as it was sent, and refuses a malformed one', () => {
  const { root, candidate } = fixture();
  const message = { type: 'apack:build-candidate', ...candidate };
  expect(readPackBuildCandidate(JSON.parse(JSON.stringify(message)))).toEqual(candidate);
  expect(readPackBuildCandidate({ ...message, unchanged: true })).toEqual({ ...candidate, unchanged: true });
  expect(() => readPackBuildCandidate({ ...message, unchanged: 'yes' })).toThrow('Build worker reported an invalid candidate');
  expect(readPackBuildCandidate({ type: 'another' })).toBeUndefined();
  for (const inputs of [undefined, [], { 'apack.json': 'not a hash' }]) {
    expect(() => readPackBuildCandidate({ ...message, inputs })).toThrow('Build worker reported an invalid candidate');
  }
  expect(() => publishPackBuild(root, { ...candidate, inputs: {} })).toThrow('Pack inputs changed before publication: apack.json.');
});
