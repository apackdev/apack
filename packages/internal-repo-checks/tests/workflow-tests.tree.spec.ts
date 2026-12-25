// What the workflows ask for is there: the files and the npm scripts they name, and the projects they have vitest run.
//
// They start only by hand, so a name that is gone is found by whoever needs one of them next. A spec file that is gone is
// found by nobody: it is a filter that matches nothing, which vitest passes over as long as another one matches.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { population } from '@apackdev/sdk/testing';
import { SUITES, WORKSPACES } from '../../../scripts/lib/steps.ts';

const WORKFLOWS = path.join(REPO_ROOT, '.github/workflows');
const workflows = (): readonly { name: string; text: string }[] =>
  population(
    'the workflows',
    fs
      .readdirSync(WORKFLOWS)
      .filter((name) => name.endsWith('.yml'))
      .map((name) => ({ name, text: fs.readFileSync(path.join(WORKFLOWS, name), 'utf-8') })),
  );

/** The vitest runs in a workflow that name projects: the config each loads, and the projects it asks for */
function projectRuns(text: string): { config: string; projects: string[] }[] {
  // A run's command continues until the next step or key
  return [...text.matchAll(/vitest\.mjs run([\s\S]*?)(?=\n\s*(?:- |[\w-]+:)|$)/g)]
    .map(([, args]) => ({
      config: args!.match(/--config ["']?([^\s"']+)/)?.[1] ?? 'vitest.config.ts',
      projects: [...args!.matchAll(/--project ["']?([^\s"']+)/g)].map(([, project]) => project!),
    }))
    .filter((run) => run.projects.length > 0);
}

/** The projects of a root configuration: the suites of its half, each by the name of its workspace */
function projectNames(config: string): readonly string[] {
  const half = config === 'vitest.config.ts' ? 'unit' : config.split('.')[1];
  const suites = SUITES.filter((suite) => suite.half === half && !suite.ofPack);
  return population(
    `the projects of ${config}`,
    suites.map(({ project }) => project),
  );
}

const missingProjects = (text: string): string[] =>
  projectRuns(text).flatMap(({ config, projects }) => {
    const names = projectNames(config);
    return projects.filter((name) => !names.includes(name)).map((name) => `${config}: ${name}`);
  });

/** From the root of the repository, which each names its files from */
const filesNamed = (text: string): string[] => text.match(/(?<![\w./-])(?:packages|tests|scripts|build)\/[\w./-]+\.(?:ts|mjs|sh)\b/g) ?? [];
const missingFiles = (text: string): string[] => filesNamed(text).filter((file) => !fs.existsSync(path.join(REPO_ROOT, file)));

const ROOT = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };

/** What a workflow has npm run, with the rest of its line */
const npmRuns = (text: string): string[] => text.match(/\bnpm run .*/g) ?? [];
const missingScripts = (text: string): string[] =>
  npmRuns(text).filter((line) => {
    const [, script = ''] = /^npm run ([\w:.-]+)/.exec(line) ?? [];
    const [, workspace] = /(?:-w|--workspace)[ =]["']?([@\w/.-]+)/.exec(line) ?? [];
    const asked = workspace === undefined ? ROOT : [...WORKSPACES.values()].find(({ name }) => name === workspace);
    return asked?.scripts?.[script] === undefined;
  });

describe('what a workflow asks for', () => {
  it('names projects its config has', () => {
    population(
      'the runs naming a project',
      workflows().flatMap(({ text }) => projectRuns(text)),
    );
    for (const { name, text } of workflows()) expect(missingProjects(text), name).toEqual([]);
  });

  it('names files that are there', () => {
    population(
      'the files named',
      workflows().flatMap(({ text }) => filesNamed(text)),
    );
    for (const { name, text } of workflows()) expect(missingFiles(text), name).toEqual([]);
  });

  it('names npm scripts that are there', () => {
    population(
      'the scripts named',
      workflows().flatMap(({ text }) => npmRuns(text)),
    );
    for (const { name, text } of workflows()) expect(missingScripts(text), name).toEqual([]);
  });

  it('reports a project no config has, whichever run names it', () => {
    const step = (args: string) =>
      `      - name: Checks\n        run: >-\n          node node_modules/vitest/vitest.mjs run ${args}\n          packages/gone.spec.ts\n      - name: Next\n`;
    expect(missingProjects(step("--project '@apackdev/ui'") + step('--project @apackdev/tools --project @apackdev/gone'))).toEqual([
      'vitest.config.ts: @apackdev/gone',
    ]);
    expect(missingProjects(step('--config vitest.integration.config.ts --project @apackdev/tools --project @apackdev/ui'))).toEqual([
      'vitest.integration.config.ts: @apackdev/ui',
    ]);
    expect(missingFiles(step(''))).toEqual(['packages/gone.spec.ts']);
  });

  it('reports an npm script that the root or the workspace it names has not', () => {
    const asked = ['npm run chain -- --dry', 'npm run build -w @apackdev/sdk', 'npm run build --workspace=@apackdev/gone', 'npm run gone'];
    expect(missingScripts(asked.map((line) => `        run: ${line}\n`).join(''))).toEqual(asked.slice(2));
  });
});
