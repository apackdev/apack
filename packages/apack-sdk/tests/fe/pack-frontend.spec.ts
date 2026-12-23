// A pack's frontend as the app registers it: what its manifest says, with the modules its bundle holds. Everything a
// definition names is found where the build puts it, so what `frontendModulesOf` lists is what this looks for.
import { state } from '@apackdev/state';
import { describe, expect, it } from 'vitest';
import { defineFeature, definePack, defineStep, text } from '../../src/define/index.ts';
import { describePack, frontendModulesOf } from '../../src/framework/describe.ts';
import { frontendRegistrationOf, type PackFrontend } from '../../src/fe/pack-frontend.ts';

const drawn = (name: string) => ({ name });
const board = defineFeature({
  description: 'A board',
  settings: { name: text({ default: '' }) },
  settingsLayout: [{ component: './Preview.vue' }],
  surface: {
    label: 'Board',
    icon: 'Kanban',
    default: true,
    state: './state.ts',
    canvas: { list: './list.vue', card: './card.vue' },
    panel: './panel.vue',
    chrome: './chrome.ts',
    hotkeys: [{ action: 'close' }],
    fallbackPanel: { label: 'Inspect', toggle: { type: 'TOGGLE' }, isShown: './is-shown.ts' },
  },
  references: {
    types: { card: { category: 'cards', icon: 'Square', svgElements: [] } },
    categories: { cards: { label: 'Cards', icon: 'Square', useItems: './use-items.ts' } },
  },
  steps: {
    stamp: defineStep({
      node: { label: 'Stamp' },
      fe: {
        nodeConfig: { icon: 'Stamp', category: 'action', connectionRules: { inputs: 1, outputs: 1 } },
        colorKey: 'action',
        components: { form: './StampForm.vue' },
        layout: './layout.ts',
      },
    }),
  },
  artifacts: { page: { icon: 'File', fe: './PageArtifact.vue' } },
  blocks: { ask: { kind: 'input', fe: './Ask.vue' }, aside: {} },
});
const pack = definePack({
  id: 'mine',
  name: 'Mine',
  features: {
    board,
    notes: defineFeature({
      description: 'Notes',
      settings: {},
      settingsForm: './settings.vue',
      surface: { label: 'Notes', icon: 'File', page: './page.vue' },
    }),
  },
  settings: { shared: { title: 'Shared', fields: {}, form: './shared.vue' } },
  textEditor: { suggestions: { extensions: { mention: './mention.ts' }, isSuggestionActive: './is-active.ts' } },
  appExtensions: { welcome: './Welcome.vue' },
});
const manifest = describePack(pack, { version: '1.0.0' });
const machine = state<{ data: { n: number } }>()({ data: { n: 0 } });

/** Each module under the keys it is named at, as a generated entry nests them */
function bundle(leaveOut?: string): PackFrontend {
  const frontend: Record<string, unknown> = {
    id: 'mine',
    icons: Object.fromEntries(['Kanban', 'Square', 'Stamp', 'File'].map((icon) => [icon, drawn(icon)])),
  };
  for (const { at, path } of frontendModulesOf(pack)) {
    if (at.join('.') === leaveOut) continue;
    let node = frontend;
    for (const key of at.slice(0, -1)) node = (node[key] ??= {}) as Record<string, unknown>;
    node[at.at(-1)!] = path === './state.ts' ? machine : drawn(path);
  }
  return frontend as unknown as PackFrontend;
}

describe('frontendRegistrationOf', () => {
  it('registers what the manifest says, with each module where it belongs', () => {
    const registration = frontendRegistrationOf(manifest, bundle());
    expect(registration.features?.board).toEqual({
      default: true,
      settingsParts: { './Preview.vue': drawn('./Preview.vue') },
      surface: {
        label: 'Board',
        icon: drawn('Kanban'),
        state: machine,
        canvas: { list: drawn('./list.vue'), card: drawn('./card.vue') },
        panel: drawn('./panel.vue'),
        chrome: drawn('./chrome.ts'),
        hotkeys: [{ action: 'close' }],
        fallbackPanel: { label: 'Inspect', toggle: { type: 'TOGGLE' }, isShown: drawn('./is-shown.ts') },
      },
      references: {
        types: { card: { category: 'cards', icon: drawn('Square'), svgElements: [] } },
        categories: { cards: { label: 'Cards', icon: drawn('Square'), useItems: drawn('./use-items.ts') } },
      },
    });
    expect(registration).toMatchObject({
      id: 'mine',
      settingsForms: { shared: drawn('./shared.vue') },
      steps: [
        {
          type: 'stamp',
          kind: 'step',
          node: { label: 'Stamp' },
          fe: {
            nodeConfig: { icon: drawn('Stamp'), category: 'action', connectionRules: { inputs: 1, outputs: 1 } },
            colorKey: 'action',
            components: { form: drawn('./StampForm.vue') },
            layout: drawn('./layout.ts'),
          },
        },
      ],
      artifacts: [{ type: 'page', fe: { icon: drawn('File'), component: drawn('./PageArtifact.vue') } }],
      blocks: [{ type: 'ask', kind: 'input', fe: { component: drawn('./Ask.vue') } }, { type: 'aside' }],
      textEditor: { suggestions: { extensions: { mention: drawn('./mention.ts') }, isSuggestionActive: drawn('./is-active.ts') } },
      appExtensions: { welcome: drawn('./Welcome.vue') },
    });
  });

  it('gives a surface that is a page the machine and the canvas the shell runs', () => {
    const { settingsForm, surface } = frontendRegistrationOf(manifest, bundle()).features!.notes!;
    expect(settingsForm).toEqual(drawn('./settings.vue'));
    expect(surface).toMatchObject({ label: 'Notes', icon: drawn('File') });
    expect(surface?.state).toHaveProperty('def');
    expect(surface?.canvas).toHaveProperty('setup');
  });

  it('refuses a bundle that lacks any module the manifest speaks of, saying which', () => {
    const named = frontendModulesOf(pack).map(({ at }) => at.join('.'));
    expect(named).not.toHaveLength(0);
    for (const at of named) {
      // A part is named by its path, which the message leaves to the manifest
      const said = at.replace(/\.parts\..*$/, '.parts');
      expect(() => frontendRegistrationOf(manifest, bundle(at)), at).toThrow(`says it has ${said}`);
    }
    expect(() => frontendRegistrationOf(manifest, { ...bundle(), icons: {} })).toThrow('says it has icons.');
    expect(() => frontendRegistrationOf({ ...manifest, id: 'other' }, bundle())).toThrow('came with the manifest of "other"');
  });
});
