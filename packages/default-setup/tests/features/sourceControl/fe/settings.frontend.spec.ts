// The two parts of source control's settings page that are more than settings: which git is used, and which repositories
// are trusted
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import type { Outcome } from '@apackdev/state';
import { byRole, fakePrompts, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import GitInUse from '#features/sourceControl/fe/GitInUse.vue';
import TrustedRepositories from '#features/sourceControl/fe/TrustedRepositories.vue';
import type { GitInUse as Found } from '#features/sourceControl/be/commands/program.ts';

const doors = vi.hoisted(() => ({ feature: {} as Record<string, unknown> }));
vi.mock('#generated/fe.ts', () => ({ useFeature: () => doors.feature }));

let prompts: ReturnType<typeof fakePrompts>;
let stop: () => void;
beforeEach(() => {
  prompts = fakePrompts();
  stop = startFeTestRuntime({ prompts });
});
afterEach(() => {
  unmountAll();
  stop();
});

const refusal = (message: string): Outcome<never> => ({ ok: false, failure: { kind: 'failed', message } }) as Outcome<never>;

/** The part, over a source control whose looks for git a case answers one by one */
async function drawGit() {
  const settings = reactive({ gitPath: '' });
  const looks: Array<(outcome: Outcome<Found>) => void> = [];
  doors.feature = { settings, run: { checkGit: () => new Promise((resolve) => looks.push(resolve)) } };
  const root = await mount(GitInUse);
  const answer = async (look: number, outcome: Outcome<Found>) => {
    looks[look]!(outcome);
    await settle();
  };
  return { root, settings, looks, answer };
}

it('says which git is used, and looks again when it is asked to', async () => {
  const { root, looks, answer } = await drawGit();
  expect(root.textContent).toContain('Looking for Git…');
  await answer(0, { ok: true, value: { program: '/usr/bin/git', version: '2.50.1' } });
  expect(root.textContent).toContain('Git 2.50.1');
  expect(root.textContent).toContain('/usr/bin/git');

  byRole('button', 'Check again').click();
  await settle();
  expect(looks).toHaveLength(2);
  await answer(1, { ok: true, value: { program: 'git', version: '2.51.0' } });
  expect(root.textContent).toContain('Git 2.51.0');
});

it('says why no git can be used, and how to get one', async () => {
  const { answer } = await drawGit();

  await answer(0, {
    ok: true,
    value: { program: '/no/git', problem: 'There is no git at /no/git.', install: 'brew install git' },
  });

  expect(byRole('alert', 'There is no git at /no/git.')).toBeTruthy();
  expect(byRole('button', 'git-scm.com')).toBeTruthy();
  expect(document.body.textContent).toContain('brew install git');
  expect(byRole('button', 'Copy what installs Git')).toBeTruthy();
});

it('says that it could not look', async () => {
  const { answer } = await drawGit();
  await answer(0, refusal('The server is gone'));
  expect(byRole('alert', 'The server is gone')).toBeTruthy();
});

it('looks for the one at a new path, whatever is still said of the old one', async () => {
  const { root, settings, looks, answer } = await drawGit();
  settings.gitPath = '/opt/git';
  await settle();
  expect(looks).toHaveLength(2);

  await answer(1, { ok: true, value: { program: '/opt/git', version: '2.60.0' } });
  await answer(0, { ok: true, value: { program: '/usr/bin/git', version: '2.50.1' } });

  expect(root.textContent).toContain('Git 2.60.0');
});

it('says why the trusted repositories can’t be shown, and not that there are none', async () => {
  const refresh = vi.fn();
  doors.feature = { view: { trustedRepositories: () => ({ data: undefined, error: 'The database is closed', refresh }) }, run: {} };
  const root = await mount(TrustedRepositories);

  expect(root.querySelector('[role="alert"]')?.textContent).toContain('The database is closed');
  expect(root.textContent).not.toContain('None');
  byRole('button', 'Try again').click();
  expect(refresh).toHaveBeenCalledOnce();
});

it('takes back the trust in a repository, and says when it could not', async () => {
  const trusted = reactive({ data: ['/work/a/.git', '/work/b/.git'] });
  const forgetTrust = vi.fn(async ({ repository }: { repository: string }) => {
    trusted.data = trusted.data.filter((name) => name !== repository);
    return { ok: true, value: undefined } as Outcome<void>;
  });
  doors.feature = { view: { trustedRepositories: () => trusted }, run: { forgetTrust } };
  const root = await mount(TrustedRepositories);

  byRole('button', 'Remove /work/a/.git').click();
  await settle();
  expect(forgetTrust).toHaveBeenCalledExactlyOnceWith({ repository: '/work/a/.git' });
  expect(root.textContent).not.toContain('/work/a/.git');
  expect(prompts.notices).toEqual([]);

  forgetTrust.mockResolvedValueOnce(refusal('The database is closed'));
  byRole('button', 'Remove /work/b/.git').click();
  await settle();
  expect(root.textContent).toContain('/work/b/.git');
  expect(prompts.notices).toMatchObject([{ kind: 'error', text: 'The database is closed' }]);
});
