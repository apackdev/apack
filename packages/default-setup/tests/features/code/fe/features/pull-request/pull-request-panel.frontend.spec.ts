// The pull request panel as it is drawn over its machine: a pull request being written is still there when the panel
// is come back to, for the branch it was written on, until GitHub has it.
import { afterEach, expect, it, vi } from 'vitest';
import { createApp, defineComponent, h, nextTick, type App } from 'vue';
import { state, system, type AnyEvent } from '@apackdev/state';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { provide as providePackState } from '#generated/state-fe.ts';
import { commitState } from '#features/code/fe/features/commit/state.ts';
import { githubState } from '#features/code/fe/features/github/state.ts';
import { pullRequestState } from '#features/code/fe/features/pull-request/state.ts';
import { createAskPort, type AskPort } from '../../_support/asks.ts';

// The editor is a textarea here: what matters is the text the form holds, not how it is edited
vi.mock('@apackdev/ui/components/tiptap/TiptapEditor', () => ({
  default: defineComponent({
    props: { modelValue: String, mode: String },
    emits: ['update:modelValue'],
    setup:
      (props, { emit }) =>
      () =>
        props.mode === 'editor'
          ? h('textarea', {
              value: props.modelValue,
              onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLTextAreaElement).value),
            })
          : h('div', props.modelValue),
  }),
}));
const { default: PullRequestPanel } = await import('#features/code/fe/features/pull-request/PullRequestPanel.vue');

const CODE_SURFACE = 'default-setup/code';

let app: App | undefined;
let sys: ReturnType<typeof system> | undefined;
let askPort: AskPort;

const settle = async () => {
  await nextTick();
  await nextTick();
};

/** Starts the surface's machines and draws the panel over them, as the window opening does and a reconnect does again */
async function connect() {
  app?.unmount();
  sys?.stop();
  document.body.replaceChildren();
  askPort = createAskPort();
  sys = system({ side: 'window' });
  sys.attach(askPort.port);
  const code = sys.start(
    CODE_SURFACE,
    state<
      {
        data: { baseDirectory: string; openFiles: unknown[]; settings: Record<string, unknown> };
        starts: { commit: typeof commitState; pr: typeof pullRequestState; github: typeof githubState };
      },
      AnyEvent
    >()({
      data: { baseDirectory: '/work/repo', openFiles: [], settings: {} },
      starts: () => ({ commit: commitState, pr: pullRequestState, github: githubState }),
    }),
  );
  const pr = sys.child(code, 'pr');
  sys.send(sys.child(code, 'commit'), { type: 'CODE_STARTED', directory: '/work/repo', openedDirectory: '/work/repo' });
  sys.send(pr, { type: 'SYNC_PANEL_SHOWN', isPanelShown: true });
  sys.send(pr, { type: 'CODE_STARTED', baseDirectory: '/work/repo' });
  await askPort.latestAsk('readStatus').answer({
    files: [],
    truncated: false,
    branch: 'feature',
    hasUpstream: true,
    commitsAhead: 0,
    commitsBehind: 0,
    watching: true,
  });
  await askPort.latestAsk('pr.CHECK_GITHUB_ACCESS').answer({ access: 'ok' });
  await noPullRequestYet();

  app = createApp({ render: () => h(PullRequestPanel) });
  providePackState(app, sys);
  app.mount(document.body.appendChild(document.createElement('div')));
  await settle();
}

/** The branch has no pull request, which is what the panel offers to create one for */
async function noPullRequestYet() {
  await askPort.latestAsk('pr.CHECK_BRANCH_PR').answer({ pr: null });
  await askPort.latestAsk('pr.GET_SMART_BASE_BRANCH').answer({ branch: 'main' });
  await askPort.latestAsk('pr.GET_BRANCH_DIFF').answer({ files: [], baseBranch: 'main' });
  await settle();
}

startFeTestRuntime({
  stateSystem: {
    read: ({ ref }: { ref: string }) =>
      ref === 'host/application'
        ? { at: 'running.connected', data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, commands: [], panelSizes: {} } }
        : sys?.read({ ref }),
    subscribe: () => () => {},
    send() {},
  } as never,
});
afterEach(() => {
  app?.unmount();
  sys?.stop();
  stopFeTestRuntime();
  document.body.replaceChildren();
});

const button = (label: string) => {
  const found = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.title === label);
  if (!found) throw new Error(`no ${label} button in: ${document.body.textContent}`);
  return found;
};
const click = async (label: string) => {
  button(label).click();
  await settle();
};
/** The form's own button, below the one of the same name that opened it */
const submit = () => [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Create PR').at(-1)!;
const title = () => document.querySelector<HTMLInputElement>('input[placeholder="PR title"]')!;
const body = () => document.querySelector('textarea')!;
async function type(field: HTMLInputElement | HTMLTextAreaElement, text: string) {
  field.value = text;
  field.dispatchEvent(new Event('input'));
  await settle();
}

it('has the pull request being written after its files were looked at and after a reconnect, until it is created', async () => {
  await connect();
  await click('Create PR');
  await askPort.latestAsk('pr.GET_PR_AUTOFILL').answer({ title: 'the commit', body: 'what it did' });
  await settle();
  await type(title(), 'what I call it');

  const back = [...document.querySelectorAll('div')].find((element) => element.textContent?.trim() === 'Back to files')!;
  back.click();
  await settle();
  expect(title()).toBeNull();
  await click('Create PR');
  expect(title().value).toBe('what I call it');

  await type(body(), 'and why');
  await connect();
  await click('Create PR');
  expect(title().value).toBe('what I call it');
  expect(body().value).toBe('and why');

  submit().click();
  expect(askPort.latestAsk('pr.CREATE_PR').event).toMatchObject({ title: 'what I call it', body: 'and why' });
  await askPort.latestAsk('pr.CREATE_PR').answer({
    pr: {
      number: 3,
      title: 'what I call it',
      body: 'and why',
      baseRefName: 'main',
      headRefName: 'feature',
      state: 'OPEN',
      isDraft: false,
      author: { login: 'me' },
      createdAt: '',
      updatedAt: 't',
      url: 'https://github.com/o/r/pull/3',
    },
  });
  await settle();

  await connect();
  await click('Create PR');
  expect(title().value, 'which leaves the next one to be written from the start').toBe('');
});
