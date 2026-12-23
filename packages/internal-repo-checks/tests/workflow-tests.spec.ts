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

/** The names a root vitest config's projects answer to: an inline one's own, else its workspace's, which is vitest's default */
async function projectNames(config: string): Promise<string[]> {
  const {
    default: { test },
  } = (await import(path.join(REPO_ROOT, config))) as { default: { test: { projects: (string | { test: { name: string } })[] } } };
  return population(`the projects of ${config}`, test.projects).map((project) => {
    if (typeof project !== 'string') return project.test.name;
    const workspace = project.endsWith('.ts') ? path.dirname(project) : project;
    return (JSON.parse(fs.readFileSync(path.join(REPO_ROOT, workspace, 'package.json'), 'utf-8')) as { name: string }).name;
  });
}

/** `*` is vitest's one wildcard in `--project` */
const matches = (filter: string, name: string) =>
  filter.split('*').length === 1
    ? filter === name
    : new RegExp(
        `^${filter
          .split('*')
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('.*')}$`,
      ).test(name);

async function missingProjects(text: string): Promise<string[]> {
  const missing: string[] = [];
  for (const { config, projects } of projectRuns(text)) {
    const names = await projectNames(config);
    missing.push(...projects.filter((filter) => !names.some((name) => matches(filter, name))).map((filter) => `${config}: ${filter}`));
  }
  return missing;
}

const missingSpecs = (text: string): string[] =>
  [...text.matchAll(/\bpackages\/[\w./-]+\.spec\.ts\b/g)]
    .map(([file]) => file)
    .filter((file) => !fs.existsSync(path.join(REPO_ROOT, file)));

describe('what a workflow asks vitest to run', () => {
  it('names projects its config has', async () => {
    population(
      'the runs naming a project',
      workflows().flatMap(({ text }) => projectRuns(text)),
    );
    for (const { name, text } of workflows()) expect(await missingProjects(text), name).toEqual([]);
  });

  it('names spec files that exist', () => {
    population(
      'the specs named',
      workflows().flatMap(({ text }) => text.match(/\bpackages\/[\w./-]+\.spec\.ts\b/g) ?? []),
    );
    for (const { name, text } of workflows()) expect(missingSpecs(text), name).toEqual([]);
  });

  it('reports a project no config has, whichever run names it', async () => {
    const step = (args: string) =>
      `      - name: Checks\n        run: >-\n          node node_modules/vitest/vitest.mjs run ${args}\n          packages/gone.spec.ts\n      - name: Next\n`;
    expect(await missingProjects(step("--project '@apackdev/cli:*'") + step('--project @apackdev/cli --project @apackdev/ui'))).toEqual([
      'vitest.config.ts: @apackdev/cli',
    ]);
    expect(await missingProjects(step('--config vitest.integration.config.ts --project @apackdev/cli --project @apackdev/ui'))).toEqual([
      'vitest.integration.config.ts: @apackdev/ui',
    ]);
    expect(missingSpecs(step(''))).toEqual(['packages/gone.spec.ts']);
  });
});
