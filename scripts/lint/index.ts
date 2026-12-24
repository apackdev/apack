// The lint rules of our own, as the plugin `apack` of both linters, with their specs in
// `packages/internal-repo-checks/tests/lint/`. Which files a rule holds for is said where it is turned on: in
// `.oxlintrc.json`, and for what only eslint reads, a Vue template, in `eslint.config.ts` and `./kit.ts`.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ESLint } from 'eslint';
import { buttonHasName } from './button-has-name.ts';
import { fileNames } from './file-names.ts';
import {
  clock,
  environment,
  injectedClock,
  inputWatch,
  repoFiles,
  reserved,
  sharedPackages,
  terminalView,
  testWaits,
} from './forbidden.ts';
import { imports } from './imports.ts';
import { STYLESHEETS } from './kit.ts';
import { reason } from './reason.ts';
import { THEME_FILES, themeClasses, themeColors } from './theme-classes.ts';

/**
 * What decides what eslint finds in a file besides the file: the rules here, what one of them reads (name it, from the
 * repository's root), and the installed plugins. `npm run lint:check` keeps what eslint found in each file until the file
 * changes or this plugin's version does, so the version is the content of all of them
 */
const DECIDES = ['package-lock.json', 'scripts/lint', ...THEME_FILES, ...STYLESHEETS];

function version(): string {
  const root = path.join(import.meta.dirname, '../..');
  const files = DECIDES.map((name) => path.join(root, name)).flatMap((at) =>
    fs.statSync(at).isDirectory() ? fs.readdirSync(at).map((name) => path.join(at, name)) : [at],
  );
  const hash = createHash('sha256');
  for (const file of files) hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}

export const apack: ESLint.Plugin = {
  meta: { name: 'apack', version: version() },
  rules: {
    'button-has-name': buttonHasName,
    'theme-classes': themeClasses,
    'theme-colors': themeColors,
    imports,
    'file-names': fileNames,
    reason,
    reserved,
    'terminal-view': terminalView,
    'shared-packages': sharedPackages,
    'repo-files': repoFiles,
    environment,
    'injected-clock': injectedClock,
    'input-watch': inputWatch,
    clock,
    'test-waits': testWaits,
  },
};

export default apack;
