// The rules oxlint can't check, over every workspace: a Vue template's (oxlint reads only the script), and the count of
// `any` each file is held to. oxlint has the rest (`npm run lint:check` runs both), and eslint leaves to it what both know.
//
// **`any` is held rather than allowed.** `eslint-suppressions.json` records how many each file still has; one more in any
// file fails, and so does one fewer until `npm run lint:update` takes the lower count. A file with no entry
// has none. The update can't raise a count.
import { globalIgnores } from 'eslint/config';
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript';
import pluginVue from 'eslint-plugin-vue';
import pluginAccessibility from 'eslint-plugin-vuejs-accessibility';
import pluginVitest from '@vitest/eslint-plugin';
import pluginOxlint from 'eslint-plugin-oxlint';
import { buttonHasName } from './scripts/lib/button-has-name.ts';

const VUE = ['packages/*/src/**/*.vue'];
const RENDERER = ['packages/renderer/**/*.ts'];

export default defineConfigWithVueTs(
  { name: 'apack/files', files: [...VUE, ...RENDERER, 'packages/*/src/**/*.ts'] },
  // oxlint has the plain JavaScript, which eslint would add to the files above by default
  globalIgnores(['**/*.{js,mjs,cjs}', '**/dist/**', '**/coverage/**', '**/.apack/**', '**/__generated__/**', '**/publish/**', 'packages/apack-cli/templates/**', 'tests/**']),

  // The directives in the source are oxlint's too, for rules this leaves to it
  { name: 'apack/directives', linterOptions: { reportUnusedDisableDirectives: 'off' } },
  { name: 'apack/typescript-parser', extends: [vueTsConfigs.base] },
  { name: 'apack/any', rules: { '@typescript-eslint/no-explicit-any': 'error' } },

  { name: 'apack/vue', files: VUE, extends: [pluginVue.configs['flat/essential'], vueTsConfigs.recommended] },
  { name: 'apack/renderer', files: RENDERER, extends: [vueTsConfigs.recommended] },
  { ...pluginVitest.configs.recommended, name: 'apack/renderer-tests', files: ['packages/renderer/tests/**/*.ts'] },
  {
    name: 'apack/vue-rules-that-do-not-apply-here',
    files: VUE,
    rules: {
      // Vue's Priority A rule guards against a single-word component name colliding with an HTML element, since
      // every HTML element is one word. It guards a global registry: these components are imported in
      // `<script setup>` and referenced by the import binding, so `<Toolbar>` resolves to the import and there is
      // no lookup for an element to collide with. It also fights the surface layout, where `canvas.vue` is the name
      // of a feature's canvas area — every feature has one, in this repo's packages and in every pack.
      'vue/multi-word-component-names': 'off',
    },
  },

  {
    // Whether someone who uses a keyboard or a screen reader can use what a mouse can. An element that is pressed is a
    // `<button>`; one that can't be (a row holding buttons of its own) takes `role="button"`, `tabindex="0"` and Enter
    // and Space. One that only closes on a click outside it, or stops one, is `role="presentation"`: Escape closes it.
    name: 'apack/vue-accessibility',
    files: VUE,
    plugins: { 'vuejs-accessibility': pluginAccessibility, apack: { rules: { 'button-has-name': buttonHasName } } },
    rules: {
      ...Object.fromEntries(Object.keys(pluginAccessibility.rules).map((rule) => [`vuejs-accessibility/${rule}`, 'error'])),
      'apack/button-has-name': 'error',
      // A label names its control by holding it or by `for`; the default asks for both
      'vuejs-accessibility/label-has-for': ['error', { required: { some: ['nesting', 'id'] } }],
      // Hovering a row only moves the highlight the arrow keys already move, or shows what focusing the button would
      'vuejs-accessibility/mouse-events-have-key-events': 'off',
      // A field the user just asked for (rename, search, a dialog's first) takes the focus because they asked for it
      'vuejs-accessibility/no-autofocus': 'off',
      // Counts what an element holds as well as itself, and the role takes away only the element's own meaning: a backdrop
      // around a dialog's buttons is what it is for
      'vuejs-accessibility/no-role-presentation-on-focusable': 'off',
      // `<select @change>` is how a select is bound; the rule is about browsers no longer supported
      'vuejs-accessibility/no-onchange': 'off',
    },
  },

  ...pluginOxlint.configs['flat/recommended'],
);
