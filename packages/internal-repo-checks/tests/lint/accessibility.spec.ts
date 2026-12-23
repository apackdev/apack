// The plugin `vuejs-accessibility` as `eslint.config.ts` takes it (`scripts/lint/accessibility.ts`)
import { Linter } from 'eslint';
import { expect, it } from 'vitest';
import * as vueParser from 'vue-eslint-parser';
import { accessibility } from '../../../../scripts/lint/accessibility.ts';

it.each([
  ['a select', '<select />', 1],
  ['an input', '<input type="text" />', 1],
  ["neither of the kit's own, whose props ask for one", '<Select /><Input type="text" />', 0],
])('asks for a label of %s', (_what, template, problems) => {
  const found = new Linter().verify(
    `<template><div>${template}</div></template>`,
    {
      files: ['**/*.vue'],
      languageOptions: { parser: vueParser as Linter.Parser },
      plugins: { 'vuejs-accessibility': accessibility },
      rules: { 'vuejs-accessibility/form-control-has-label': 'error' },
    },
    'Panel.vue',
  );
  expect(found.map(({ ruleId }) => ruleId)).toEqual(Array.from({ length: problems }, () => 'vuejs-accessibility/form-control-has-label'));
});
