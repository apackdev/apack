// What eslint holds every screen to: the kit draws its controls (`@apackdev/ui/design`), its classes are the app's theme, and
// it asks and tells through the shell. `packages/apack-ui/CLAUDE.md` says what to take for what.
import type { ESLint, Linter } from 'eslint';
import pluginVue from 'eslint-plugin-vue';

/**
 * The screens that are still drawn another way, by the branch that replaces them. `internal-repo-checks`' `lint/kit.spec.ts`
 * holds each to be so: one that is converted leaves this list with the change that converts it. A new screen never enters it.
 */
export const NOT_ON_THE_KIT: Readonly<Record<string, readonly string[]>> = {
  'rework/agents': [
    'packages/default-setup/src/extensions/artifacts/viewers/claude-session-artifact.vue',
    'packages/default-setup/src/extensions/artifacts/viewers/codex-session-artifact.vue',
    'packages/default-setup/src/extensions/blocks/input/ApprovalButtons.vue',
    'packages/default-setup/src/extensions/blocks/input/ChoiceInput.vue',
    'packages/default-setup/src/extensions/blocks/input/FilePickerInput.vue',
    'packages/default-setup/src/extensions/blocks/input/ProjectSelectInput.vue',
    'packages/default-setup/src/extensions/blocks/input/QuestionInput.vue',
    'packages/default-setup/src/extensions/blocks/input/TextInput.vue',
    'packages/default-setup/src/features/threads/fe/chat/FileBlock.vue',
    'packages/default-setup/src/features/threads/fe/chat/ImageThumbnail.vue',
    'packages/default-setup/src/features/threads/fe/chat/ModePhaseSelector.vue',
    'packages/default-setup/src/features/threads/fe/chat/QuickPromptsPopup.vue',
    'packages/default-setup/src/features/threads/fe/chat/RevertHistoryPopup.vue',
    'packages/default-setup/src/features/threads/fe/chat/StatusLine.vue',
    'packages/default-setup/src/features/threads/fe/chat/chat.vue',
    'packages/default-setup/src/features/threads/fe/chat/input.vue',
    'packages/default-setup/src/features/threads/fe/chat/interactions/InteractionContainer.vue',
    'packages/default-setup/src/features/threads/fe/chat/message.vue',
    'packages/default-setup/src/features/threads/fe/chat/pause-svg.vue',
    'packages/default-setup/src/features/threads/fe/chat/square-svg.vue',
    'packages/default-setup/src/features/threads/fe/settings.vue',
  ],
  'rework/code': ['packages/default-setup/src/features/code/**'],
  'rework/developer': ['packages/default-setup/src/features/database/**', 'packages/default-setup/src/features/logs/**'],
  'rework/flows': [
    'packages/apack-ui/src/components/BaseForm.vue',
    'packages/apack-ui/src/components/BaseNode.vue',
    'packages/apack-ui/src/components/JsonSchemaEditor.vue',
    'packages/apack-ui/src/components/RunNodeListItem.vue',
    'packages/apack-ui/src/components/TipSection.vue',
    'packages/apack-ui/src/components/node-styles.ts',
    'packages/apack-ui/src/design/Autocomplete.vue',
    'packages/apack-ui/src/design/CategoryFilter.vue',
    'packages/apack-ui/src/design/CollapsibleSection.vue',
    'packages/apack-ui/src/design/ParameterRow.vue',
    'packages/default-setup/src/extensions/steps/**',
    'packages/default-setup/src/features/actions/**',
    'packages/default-setup/src/features/brain/**',
    'packages/default-setup/src/features/flows/fe/canvas/**',
    'packages/default-setup/src/features/flows/fe/settings.vue',
    'packages/default-setup/src/features/prompts/**',
  ],
  'rework/kit': ['packages/renderer/src/views/packs/**'],
  'rework/pages': ['packages/default-setup/src/features/library/**', 'packages/default-setup/src/features/notes/**'],
};

/** What there is for each element a browser has a control for */
const CONTROLS = [
  {
    element: 'button',
    message:
      'Draw a button with `Button`, `IconButton` or `CopyButton`, a row of a list with `RowButton`, and one that opens what is under it with `Disclosure` (@apackdev/ui/design).',
  },
  { element: 'select', message: 'Draw a choice with `Select`, `Segmented` or `Menu` (@apackdev/ui/design).' },
  {
    element: 'input',
    message:
      'Draw a field with `TextField` (`bare` for one without a box), `SearchBox`, `NumberField`, `Checkbox`, `Switch` or `Slider` (@apackdev/ui/design).',
  },
  { element: 'textarea', message: 'Draw a field for longer text with `TextArea` or `CodeEditor` (@apackdev/ui/design).' },
];

const EVERY_ICON = { name: 'lucide-vue-next', importNames: ['icons'], message: 'It brings every icon there is. Import the ones you draw.' };
const REKA = { name: 'reka-ui', message: 'The kit is what is built on it: take its component (@apackdev/ui/design).' };

/** The stylesheets of the repository that name classes a component may write */
export const STYLESHEETS = ['packages/apack-ui/src/components/tiptap/tiptap-theme.css', 'packages/renderer/src/style.css'];

/**
 * The blocks of `eslint.config.ts` that hold every screen to the kit but those `except` names. `apack` is the plugin of our
 * own rules (`./index.ts`)
 */
export function kitLint(apack: ESLint.Plugin, except: readonly string[]): Linter.Config[] {
  return [
    {
      name: 'apack/kit',
      files: ['packages/{apack-ui,default-setup,renderer}/src/**/*.{vue,ts}'],
      ignores: ['**/be/**', ...except],
      plugins: { vue: pluginVue as never, apack },
      rules: {
        'apack/theme-classes': ['error', { stylesheets: STYLESHEETS }],
        'apack/theme-colors': 'error',
        'vue/no-restricted-html-elements': ['error', ...CONTROLS],
        // `alert`, `confirm` and `prompt` of the browser stop every window of the app. The shell's are imported, so known here
        'no-alert': 'error',
        'no-restricted-imports': ['error', { paths: [EVERY_ICON, REKA] }],
        // A component's look is in its classes. A block is for what they can't say: an animation, the markup of a library
        'vue/block-lang': ['error', { style: { allowNoLang: true } }],
        'vue/enforce-style-attribute': ['error', { allow: ['scoped'] }],
      },
    },
    {
      name: 'apack/kit-itself',
      files: ['packages/apack-ui/src/**'],
      ignores: [...except],
      rules: { 'no-restricted-imports': ['error', { paths: [EVERY_ICON] }] },
    },
    {
      name: 'apack/kit-controls',
      files: ['packages/apack-ui/src/design/**'],
      ignores: [...except],
      rules: { 'vue/no-restricted-html-elements': 'off' },
    },
  ];
}
