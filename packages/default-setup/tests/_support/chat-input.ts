// The field a message is written in, in a window of its own.
import { system } from '@apackdev/state';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { fakePrompts, fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { vi } from 'vitest';
import { nextTick, reactive, watch } from 'vue';
import type { Where } from '#features/agents/be/agents.ts';
import type { FoundModels, FoundSkills } from '#features/agents/be/provider.ts';
import type { AgentInfo, Chosen } from '#features/agents/be/views.ts';
import type { PageCommand } from '#features/pages/views.ts';
import ChatInput from '#features/threads/fe/chat/input.vue';
import threadsState from '#features/threads/fe/state.ts';
import { provide } from '#generated/fe.ts';
import { ref } from '#generated/ref.ts';
import { CLAUDE_CODE, CLAUDE_MODELS } from './agent-infos.ts';
import { mount, unmountAll } from './page.ts';

const SHELL = {
  at: 'running.connected',
  data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, panelSizes: {} },
};

/** The agent a message goes to, with one command of its own */
const AGENT = { ...CLAUDE_CODE, commands: [{ name: 'goal', description: 'Work until it is reached', usage: '<goal>' }] };

let sys: ReturnType<typeof system>;

/** Stands in for what the text field asks of a browser and jsdom does not have */
export function standInForLayout(): void {
  const observer = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.stubGlobal('ResizeObserver', observer);
  vi.stubGlobal('IntersectionObserver', observer);
  Element.prototype.scrollIntoView = () => {};
}

/** What the agent says that it has of its own. Where it can't be asked, this fails with why */
export type FindSkills = (where: Where) => Promise<FoundSkills>;

/** What a case can give the field that is not a word of its own */
interface Others {
  /** The slash commands the user wrote */
  pages?: readonly PageCommand[];
  findSkills?: FindSkills;
  /** Another agent, and the models that it has */
  agent?: AgentInfo;
  models?: FoundModels;
  /** The folder that the agent works in where the message goes and no other was chosen for it, which may be another later */
  folder?: () => string | undefined;
  /** Where the notices go that the user is shown */
  prompts?: ReturnType<typeof fakePrompts>;
}

/** Draws the field, and answers its props, which can be changed */
export async function openChatInput(given: Record<string, unknown> = {}, others: Others = {}): Promise<Record<string, unknown>> {
  const { pages = [], findSkills = async () => ({ skills: [] }), agent = AGENT, models = CLAUDE_MODELS, folder, prompts } = others;
  standInForLayout();
  localStorage.clear();
  const views = new Map<string, (where: Where) => unknown>([
    [`${ref('agents')} agents`, () => [agent]],
    [`${ref('agents')} chosen`, (where) => ({ ...(props.chosen as Chosen), folder: where.folder ?? folder?.() })],
    [`${ref('agents')} models`, () => models],
    [`${ref('pages')} commands`, () => pages],
  ]);
  startFeTestRuntime({
    settings: fakeSettings(),
    prompts,
    stateSystem: { read: () => SHELL, subscribe: () => () => {}, send() {} } as never,
    client: {
      ask: (feature, name, args, _progress, done) => {
        // It has the models that it had
        const answers: Record<string, (where: Where) => Promise<unknown>> = { findSkills, findModels: async () => undefined };
        const answer = feature === ref('agents') ? answers[name] : undefined;
        if (!answer) throw new Error(`Nobody answers ${name} of ${feature} here`);
        answer(args as Where).then(
          (value) => done({ ok: true, value }),
          (error) => done({ ok: false, failure: { kind: 'not-there', message: errorMessage(error) } }),
        );
        return () => {};
      },
      watchView: ({ ref: feature, view, args }, observe) => {
        const read = views.get(`${feature} ${view}`);
        return read
          ? watch(
              () => read(args as Where),
              (value) => observe({ ok: true, commit: 1, value }),
              { immediate: true },
            )
          : () => {};
      },
    },
  });
  sys = system({ side: 'window' });
  sys.start('default-setup/threads', threadsState);
  const props = reactive({
    where: { agent: agent.id },
    chosen: { agent: agent.id, mode: 'edits', isModeHeld: false, model: 'default', isEffortChosen: false, fast: false },
    messages: [],
    isWorking: false,
    canStop: false,
    quickPromptsAt: null,
    isDictating: false,
    say: vi.fn(async () => true),
    ...given,
  });
  await mount(ChatInput, props, (app) => provide(app, sys));
  await nextTick();
  return props;
}

export function closeChatInput(): void {
  unmountAll();
  sys.stop();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
}
