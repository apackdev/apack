/** What eslint reports of a screen by the rules that hold it to the kit (`scripts/lint/kit.ts`), leaving no screen out */
import { Linter } from 'eslint';
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript';
import { expect } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { apack } from '../../../../scripts/lint/index.ts';
import { kitLint } from '../../../../scripts/lint/kit.ts';

export const SCREEN = 'packages/renderer/src/views/Screen.vue';

const config = defineConfigWithVueTs(vueTsConfigs.base, ...kitLint(apack, []), {
  // A file says which rules it is excused from, and most of those are not among these
  linterOptions: { reportUnusedDisableDirectives: 'off' },
});

/** What is reported of a file, each by the rule and what the rule calls it */
export function kitProblems(text: string, file = SCREEN): string[] {
  return new Linter({ cwd: REPO_ROOT })
    .verify(text, config as Linter.Config[], { filename: file })
    .map(({ ruleId, messageId, message }) => {
      expect(ruleId, message).not.toBeNull();
      return ruleId!.startsWith('apack/') ? messageId! : ruleId!;
    });
}
