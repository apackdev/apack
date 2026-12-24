// The lint rule `apack/imports`: what a workspace imports is what the steps of `npm run chain` know that it reads, or a
// change there would leave what was checked before it standing. They read that from its `package.json`, for a workspace it
// imports by name, and from `BY_PATH` (`scripts/lib/steps.ts`) for what it takes by a path that leaves its folder.
//
// A folder that stands on its own in its workspace imports what `APART` says, and nothing else of the repository.
//
// It also says what TypeScript answers with "Cannot find module" alone: how a module becomes public. And the host's features
// are held to what `cross-feature-imports` asks of a pack's, which `apack pack validate` runs.
import * as path from 'node:path';
import type { Rule } from 'eslint';
import type { Literal } from 'estree';
import { packageName } from '@apackdev/host/build/specifiers';
import { isUnder } from '../lib/runner.ts';
import { namesOf, takenBy, WORKSPACES } from '../lib/steps.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const BY_NAME = new Map([...WORKSPACES.values()].map((manifest) => [manifest.name, manifest]));
/** Worked out once for each workspace, and not for every file in it */
const TAKEN = new Map([...WORKSPACES.keys()].map((dir) => [dir, takenBy(dir)]));

/** The folders that stand on their own in their workspace, and what each may import of this repository besides: a package, or a folder beside it */
export const APART: Readonly<Record<string, readonly string[]>> = {
  // The formats load where Node does not: in a browser and in a worker
  'packages/host/src/pack-format': ['@apackdev/sdk'],
  'packages/tools/src/pack-build': ['@apackdev/sdk', '@apackdev/host/pack-format'],
  // It binds a runtime to test in, so it reaches the host, and nothing of the command beside it
  'packages/tools/src/testing': ['@apackdev/sdk', '@apackdev/host', 'packages/tools/src/pack-build'],
};

/** The specifier of an import of any form, one of a type included */
export const SPECIFIER =
  ':matches(ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration, ImportExpression, TSImportType) > Literal';

/** A file of a feature, by the feature and the half it is in */
const FEATURE = /^packages\/[^/]+\/src\/features\/([^/]+)\/(?:(be|fe)\/)?/;

export const imports: Rule.RuleModule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      name: '{{home}} imports {{name}} and its package.json does not name it, so the steps of `npm run chain` miss a change there',
      path: '{{target}} is outside {{home}}, and the steps of `npm run chain` miss a change there: import its package by name, or add it to `BY_PATH` (scripts/lib/steps.ts)',
      apart: '{{folder}} stands on its own, and imports {{what}}. Of this repository it may import {{may}}',
      feature: "{{target}} is another feature's frontend: read what its surface publishes, or send it an event",
      entry:
        "No `exports` of {{name}} has {{specifier}}. A component of the kit is public by a module beside it: `export { default } from './X.vue'` in X.ts, then `npm run exports:update -w @apackdev/ui`",
    },
  },
  create(context) {
    const file = path.relative(ROOT, context.filename).split(path.sep).join('/');
    const [, home, dir] = /^((?:packages|tests\/packs)\/([^/]+))\//.exec(file) ?? [];
    if (home === undefined || dir === undefined) return {};
    const workspace = home.startsWith('packages/') ? WORKSPACES.get(dir) : undefined;
    const taken = TAKEN.get(workspace ? dir : '') ?? [home];
    const [, feature] = FEATURE.exec(file) ?? [];
    const apart = Object.entries(APART).find(([folder]) => isUnder(file, folder));
    /** What is imported is a package with its entry, or a path from the repository's root */
    const holdApart = (node: Rule.Node, what: string) => {
      if (apart === undefined) return;
      const [folder, others] = apart;
      if ([folder, ...others].some((place) => isUnder(what, place))) return;
      context.report({ node, messageId: 'apart', data: { folder, what, may: others.join(', ') } });
    };
    return {
      [SPECIFIER](node: Rule.Node) {
        const specifier = (node as Literal).value as string;
        if (specifier.startsWith('.')) {
          const target = path.posix.join(path.posix.dirname(file), specifier);
          if (!taken.some((input) => isUnder(target, input))) context.report({ node, messageId: 'path', data: { home, target } });
          holdApart(node, target);
          const [, imported, half] = FEATURE.exec(target) ?? [];
          if (feature !== undefined && half === 'fe' && imported !== feature)
            context.report({ node, messageId: 'feature', data: { target } });
          return;
        }
        const name = packageName(specifier);
        const imported = BY_NAME.get(name);
        if (imported === undefined) return;
        holdApart(node, specifier);
        if (workspace && name !== workspace.name && !namesOf(workspace).includes(name))
          context.report({ node, messageId: 'name', data: { home, name } });
        const entry = `.${specifier.slice(name.length)}`;
        const isEntry = (exported: string) => exported === entry || (exported.endsWith('/*') && entry.startsWith(exported.slice(0, -1)));
        if (imported.exports && !Object.keys(imported.exports).some(isEntry))
          context.report({ node, messageId: 'entry', data: { name, specifier } });
      },
    };
  },
};
