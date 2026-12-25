// The two lint rules over what a file imports, `apack/imports` and `apack/file-names`, run by oxlint over code that stands
// where the case says it does in this repository
import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { apack } from '../../../../scripts/lint/index.ts';

RuleTester.describe = describe;
RuleTester.it = it;
const tester = new RuleTester({ cwd: REPO_ROOT });

const at = (filename: string, code: string) => ({ filename, code });
const refused = (filename: string, code: string, messageId: string) => ({ filename, code, errors: [{ messageId }] });

const SDK = 'packages/sdk/src/case.ts';
const HOST = 'packages/host/src/case.ts';
const COMPILER = 'packages/tools/src/pack-build/case.ts';
const FEATURE = 'packages/host/src/features/settings/fe/case.ts';

tester.run('imports', apack.rules!.imports as never, {
  valid: [
    at(HOST, "import { untypedQuery } from '@apackdev/sdk/ears';"),
    at(SDK, "import { ref } from 'vue';"),
    at(SDK, "import { settles } from './testing/waiting.ts';"),
    // By its own name, as a package may
    at(SDK, "import { settles } from '@apackdev/sdk/testing';"),
    at('packages/sdk/vitest.config.ts', "import { hostSuite } from '../../scripts/lib/host-suite.ts';"),
    at(FEATURE, "import { settings } from './machine.ts'; import { target } from '../target.ts'; import { all } from '../../index.ts';"),
    at('packages/host/src/fe/case.ts', "export { settings } from '../features/settings/fe/machine.ts';"),
    at('packages/renderer/src/case.ts', "import { Button } from '@apackdev/ui/design/Button'; import '@apackdev/ui/tokens.css';"),
    at('packages/main/tests/case.spec.ts', "const server = import.meta.resolve('@app/server/dist/server.js');"),
    at(COMPILER, "import { PACK_FILE } from '@apackdev/pack-format'; import { listing } from './listing.ts';"),
    // A folder beside it that it may
    at('packages/tools/src/testing/case.ts', "import { packageBuild } from '../pack-build/index.ts';"),
  ],
  invalid: [
    refused(COMPILER, "import { exportPack } from '../commands/archive.ts';", 'apart'),
    refused(COMPILER, "import { createBus } from '@apackdev/host/bus';", 'apart'),
    refused('packages/pack-format/src/case.ts', "import { createBus } from '@apackdev/host/bus';", 'name'),
    refused(SDK, "import { createBus } from '@apackdev/host/bus';", 'name'),
    refused(SDK, "import type { Bus } from '@apackdev/host/bus';", 'name'),
    refused(SDK, "type Bus = import('@apackdev/host/bus').Bus;", 'name'),
    refused(SDK, "export { createBus } from '@apackdev/host/bus';", 'name'),
    refused(SDK, "const { createBus } = await import('@apackdev/host/bus');", 'name'),
    refused(SDK, "import { createBus } from '../../host/src/bus/index.ts';", 'path'),
    refused(
      'tests/packs/external-pack/tests/case.spec.ts',
      "import { createBus } from '../../../../packages/host/src/bus/index.ts';",
      'path',
    ),
    refused(FEATURE, "import { packs } from '../../packs/fe/machine.ts';", 'feature'),
    refused('packages/renderer/src/case.ts', "import Button from '@apackdev/ui/design/Button.vue';", 'entry'),
    refused('packages/default-setup/src/case.ts', "import { bus } from '@apackdev/sdk/no-such-module';", 'entry'),
  ],
});

/** A finding of a name that is no file's, and what the fix makes of it */
const renamed = (filename: string, from: string, to: string) => ({
  filename,
  code: `import { x } from '${from}'; export * from '${from}';`,
  output: `import { x } from '${to}'; export * from '${to}';`,
  errors: 2,
});

tester.run('file-names', apack.rules!['file-names'] as never, {
  valid: [
    at(SDK, "import { settles } from './testing/waiting.ts';"),
    at(SDK, "import { settles } from '@apackdev/sdk/testing';"),
    // A file nothing has is for the compiler to refuse
    at(SDK, "import { nothing } from './no-such-module';"),
  ],
  invalid: [
    renamed(SDK, './testing/waiting', './testing/waiting.ts'),
    renamed(SDK, './testing/waiting.js', './testing/waiting.ts'),
    renamed(SDK, './testing', './testing/index.ts'),
    renamed('packages/ui/src/case.ts', './design/Button', './design/Button.ts'),
  ],
});
