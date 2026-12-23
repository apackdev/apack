// What `format:check` holds to one way of being written, and whether the chain sees every bit of it change.
//
// The formatter reads more than any other check does (workflows, JSON and pages beside the source), and a file it reads
// that its step does not declare is one that can be committed unformatted while the step stays cached. Which files those
// are is asked of the formatter: under line ends nothing here is written with, it lists every file it reads.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { inputFiles, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { CHAIN_STEPS } from '../../../scripts/lib/chain-steps.ts';
import { repoFiles } from './_support/repo-files.ts';

const OXFMT = path.join(REPO_ROOT, 'node_modules/oxfmt/bin/oxfmt');
const CONFIG = path.join(REPO_ROOT, '.oxfmtrc.json');

let scratch: string;
let formatted: string[];

beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-format-scope-'));
  const config = path.join(scratch, 'crlf.json');
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(CONFIG, 'utf-8')), endOfLine: 'crlf' }));
  // It exits 1 when it lists any, as it does here
  const { stdout } = await execFileWhileWorking(process.execPath, [OXFMT, '--list-different', '--config', config, '.'], {
    cwd: REPO_ROOT,
  }).catch((listed: { stdout: string }) => listed);
  formatted = stdout.split('\n').filter(Boolean);
});
afterAll(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

describe('the format check', () => {
  it('reads the source, the pages and the workflows', () => {
    expect(formatted).toEqual(
      expect.arrayContaining([
        'packages/apack-sdk/src/index.ts',
        'packages/renderer/index.html',
        'packages/apack-ui/src/design/Button.vue',
        '.github/workflows/ci.yml',
      ]),
    );
  });

  it('runs again when any file it reads changes', () => {
    const step = CHAIN_STEPS.find(({ name }) => name === 'format:check')!;
    const declared = new Set(step.inputs.flatMap((input) => inputFiles(path.join(REPO_ROOT, input))));
    expect(
      formatted.filter((file) => !declared.has(file)),
      'add these to EVERY_SOURCE, or to .prettierignore with a reason',
    ).toEqual([]);
    // Nor any that says how it writes them, or which it leaves out: it follows every `.gitignore`, as git does
    const settings = ['.oxfmtrc.json', '.editorconfig', '.prettierignore', ...repoFiles('.gitignore', '**/.gitignore')];
    expect(settings.filter((file) => !declared.has(file))).toEqual([]);
  });

  it('leaves what a string holds as it was written', async () => {
    const dir = path.join(scratch, 'strings');
    fs.mkdirSync(dir);
    fs.copyFileSync(CONFIG, path.join(dir, '.oxfmtrc.json'));
    const file = path.join(dir, 'query.ts');
    fs.writeFileSync(file, 'const   asked = /* GraphQL */ `query($owner: String!) { repository(owner: $owner) { id } }`\n');
    await execFileWhileWorking(process.execPath, [OXFMT, '.'], { cwd: dir });
    expect(fs.readFileSync(file, 'utf-8')).toBe(
      'const asked = /* GraphQL */ `query($owner: String!) { repository(owner: $owner) { id } }`;\n',
    );
  });

  it('leaves out only what is there', () => {
    const files = repoFiles();
    const left = fs
      .readFileSync(path.join(REPO_ROOT, '.prettierignore'), 'utf-8')
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'));
    expect(left).not.toEqual([]);
    // A line with a slash inside it is from the root, and any other is of that name wherever it is, as git reads one
    const matches = (line: string) => {
      const name = line.replace(/\/$/, '');
      const pattern = `${name.includes('/') ? '' : '**/'}${name}${name === line ? '' : '/**'}`;
      return files.some((file) => path.matchesGlob(file, pattern));
    };
    expect(
      left.filter((line) => !matches(line)),
      'these name nothing any more',
    ).toEqual([]);
  });
});
