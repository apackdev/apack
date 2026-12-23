// What the workflows ask vitest to run is there to be run.
//
// The workflows start only by hand, so a project or spec they name that is gone is found by whoever needs
// one of them next. A project no config has stops the run with a startup error. A spec file that isn't there is worse:
// it is a filter that matches nothing, which vitest passes over as long as another one matches.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { population } from '@apackdev/sdk/testing';
import { SUITES } from '../../../scripts/lib/steps.ts';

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
    suites.map(({ workspace }) => workspace),
  );
}

const missingProjects = (text: string): string[] =>
  projectRuns(text).flatMap(({ config, projects }) => {
    const names = projectNames(config);
    return projects.filter((name) => !names.includes(name)).map((name) => `${config}: ${name}`);
  });

const missingSpecs = (text: string): string[] =>
  [...text.matchAll(/\bpackages\/[\w./-]+\.spec\.ts\b/g)]
    .map(([file]) => file)
    .filter((file) => !fs.existsSync(path.join(REPO_ROOT, file)));

describe('what a workflow asks vitest to run', () => {
  it('names projects its config has', () => {
    population(
      'the runs naming a project',
      workflows().flatMap(({ text }) => projectRuns(text)),
    );
    for (const { name, text } of workflows()) expect(missingProjects(text), name).toEqual([]);
  });

  it('names spec files that exist', () => {
    population(
      'the specs named',
      workflows().flatMap(({ text }) => text.match(/\bpackages\/[\w./-]+\.spec\.ts\b/g) ?? []),
    );
    for (const { name, text } of workflows()) expect(missingSpecs(text), name).toEqual([]);
  });

  it('reports a project no config has, whichever run names it', () => {
    const step = (args: string) =>
      `      - name: Checks\n        run: >-\n          node node_modules/vitest/vitest.mjs run ${args}\n          packages/gone.spec.ts\n      - name: Next\n`;
    expect(missingProjects(step("--project '@apackdev/ui'") + step('--project @apackdev/cli --project @apackdev/gone'))).toEqual([
      'vitest.config.ts: @apackdev/gone',
    ]);
    expect(missingProjects(step('--config vitest.integration.config.ts --project @apackdev/cli --project @apackdev/ui'))).toEqual([
      'vitest.integration.config.ts: @apackdev/ui',
    ]);
    expect(missingSpecs(step(''))).toEqual(['packages/gone.spec.ts']);
  });
});
