import * as fs from 'node:fs';
import * as path from 'node:path';
import { FRONTEND_ENTRY, PACK_FILE } from '../pack-format/index.ts';

/** A pack directory on this machine whose frontend a dev server can serve from source */
export interface DevPackFrontend {
  id: string;
  /** Its `FRONTEND_ENTRY`, which codegen writes and the pack's own typecheck reads */
  feEntry: string;
}

/**
 * The pack directories a dev server serves frontends from source for: every pack under `packagesRoot` whose
 * codegen has written a frontend entry, plus every directory named in `APACK_DEV_PACK_DIRS` (separated as
 * `PATH` is, or by commas, and relative to `cwd`) — which is how a pack outside the workspace, `tests/packs/*`
 * among them, joins the same loop.
 *
 * It grants no manifest shipping privilege. A pack is eligible here because its source is on this disk, which is
 * the only thing a dev server can act on.
 */
export function discoverDevPackFrontends(
  packagesRoot: string,
  extraDirs: string | undefined,
  cwd: string,
  warn: (message: string) => void = (message) => console.warn(message),
): DevPackFrontend[] {
  const scanned = fs.existsSync(packagesRoot)
    ? fs
        .readdirSync(packagesRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.resolve(packagesRoot, entry.name))
    : [];
  const named = (extraDirs ?? '')
    .split(path.delimiter)
    .flatMap((dirs) => dirs.split(','))
    .filter(Boolean)
    .map((dir) => path.resolve(cwd, dir));
  const found: DevPackFrontend[] = [];
  for (const dir of [...scanned, ...named]) {
    // A scanned directory that is not a pack is ordinary; one the caller named by hand and that yields
    // nothing is a typo they would otherwise find by wondering why their edits do nothing
    const reject = (why: string) => {
      if (named.includes(dir)) warn(`[dev-pack-frontends] APACK_DEV_PACK_DIRS names ${dir}, which ${why}`);
    };
    if (!fs.existsSync(path.join(dir, PACK_FILE))) {
      reject(`has no ${PACK_FILE}`);
      continue;
    }
    const feEntry = path.join(dir, FRONTEND_ENTRY);
    const id = fs.existsSync(feEntry) ? idInEntry(feEntry) : undefined;
    if (!id) {
      reject(`has no frontend, or none generated yet: run apack pack build --codegen in it`);
      continue;
    }
    if (!found.some((pack) => pack.id === id)) found.push({ id, feEntry });
  }
  return found;
}

/**
 * The pack a generated frontend entry is of, which is the first thing it exports (`frontendModules`,
 * `@apackdev/tools/pack-build`). `pack.ts` says it too, and reading that takes TypeScript, which every start of a dev server
 * would then load.
 */
const idInEntry = (feEntry: string): string | undefined => /export default \{\s*id: '([^']+)'/.exec(fs.readFileSync(feEntry, 'utf8'))?.[1];

/**
 * The module a dev server's renderer imports to get those frontends: one loader per pack, each a dynamic
 * import of a literal path so the bundler traces it and serves the pack's own `.vue` files through its
 * module graph — which is what makes a component edit a patch rather than a reload.
 *
 * It is empty in a production build, where there is no source to serve and every pack's frontend is
 * fetched over `pack://` from the bundle its own `apack pack build` wrote.
 */
export function devPackFrontendsModule(packs: readonly DevPackFrontend[]): string {
  const lines = packs.map((pack) => `  ${JSON.stringify(pack.id)}: () => import(${JSON.stringify(pack.feEntry)}),`);
  return `export default {\n${lines.join('\n')}\n};\n`;
}
