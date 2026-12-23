// The GitHub sign-in as it is drawn: who the app is signed in as, the code of a sign-in under way, and how the last ended.
import { afterEach, expect, it } from 'vitest';
import { getCurrentInstance, h, nextTick } from 'vue';
import { state, system, type AnyEvent } from '@apackdev/state';
import { byRole, mount, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import { provide } from '#generated/state-fe.ts';
import type { CodeGitHubData } from '#features/code/fe/features/github/state.ts';
import GitHubAccount from '#features/code/fe/features/github/GitHubAccount.vue';

const CODE_SURFACE = 'default-setup/code';
type Asked = 'github.GET_ACCOUNT' | 'github.SIGN_IN' | 'github.CANCEL_SIGN_IN' | 'github.SIGN_OUT';
type GithubEvent = { type: 'test.CODE'; userCode: string } | { type: Asked };
let sys: ReturnType<typeof system> | undefined;

afterEach(() => {
  unmountAll();
  sys?.stop();
  sys = undefined;
});

const codeOf = (userCode: string) => ({ userCode, verificationUri: 'https://github.com/login/device', expiresAt: 0 });

/** The sign-in as it stands, drawn: what the window then asks, and a way to say what comes of it */
async function draw(at: 'idle' | 'signingIn', data: CodeGitHubData) {
  const asked: Asked[] = [];
  const ask = ({ type }: { type: Asked }) => {
    asked.push(type);
  };
  const github = state<{ data: CodeGitHubData; states: { idle: {}; signingIn: {} } }, GithubEvent>()({
    initial: at,
    data,
    states: { idle: {}, signingIn: {} },
    on: {
      'test.CODE': ({ userCode }) => ({ data: { code: codeOf(userCode) } }),
      'github.GET_ACCOUNT': ask,
      'github.SIGN_IN': ask,
      'github.CANCEL_SIGN_IN': ask,
      'github.SIGN_OUT': ask,
    },
  });
  sys = system({ side: 'window' });
  const code = sys.start(CODE_SURFACE, state<{ starts: { github: typeof github } }, AnyEvent>()({ starts: () => ({ github }) }));
  const child = sys.child(code, 'github');
  await mount({
    setup() {
      provide(getCurrentInstance()!.appContext.app, sys!);
      return () => h(GitHubAccount);
    },
  });
  return { asked, send: (event: GithubEvent) => sys!.send(child, event) };
}

const NOBODY: CodeGitHubData = { account: null, code: null, failure: null };

it('says a code is copied once it is, and offers to copy the next one GitHub gives', async () => {
  const copied: string[] = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });
  const { send } = await draw('signingIn', { ...NOBODY, code: codeOf('AAAA-1111') });
  byRole('button', 'Copy the code').click();
  await settle();
  expect(copied).toEqual(['AAAA-1111']);
  expect(byRole('button', 'Copied')).toBeTruthy();

  send({ type: 'test.CODE', userCode: 'BBBB-2222' });
  await nextTick();
  await nextTick();

  expect(document.body.textContent).toContain('BBBB-2222');
  expect(byRole('button', 'Copy the code')).toBeTruthy();
});

it('signs in, with how the last sign-in ended beside it', async () => {
  const { asked } = await draw('idle', { ...NOBODY, failure: { reason: 'expired', message: 'The code ran out' } });
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('The code ran out');
  byRole('button', 'Sign in to GitHub').click();
  expect(asked).toEqual(['github.GET_ACCOUNT', 'github.SIGN_IN']);
});

it('offers no sign-in before it is known who the app is signed in as', async () => {
  await draw('idle', { ...NOBODY, account: undefined });
  expect((byRole('button', 'Sign in to GitHub') as HTMLButtonElement).disabled).toBe(true);
});

it('says who the app is signed in as, and signs out', async () => {
  const { asked } = await draw('idle', { ...NOBODY, account: { login: 'octocat' } });
  expect(document.body.textContent).toContain('Signed in as octocat');
  byRole('button', 'Sign out').click();
  expect(asked).toEqual(['github.GET_ACCOUNT', 'github.SIGN_OUT']);
});

it('says why signing out left the app signed in', async () => {
  await draw('idle', { ...NOBODY, account: { login: 'octocat' }, failure: { reason: 'failed', message: 'The keychain is locked' } });
  expect(document.body.textContent).toContain('Signed in as octocat');
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('The keychain is locked');
});
