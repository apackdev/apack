// The lint rules of our own, as the eslint plugin `apack`: each is a file, named for what it asks. Which files one holds for
// is said in `eslint.config.ts`, and for the screens in `./kit.ts`.
import type { ESLint } from 'eslint';
import { buttonHasName } from '../lib/button-has-name.ts';
import { themeClasses, themeColors } from './theme-classes.ts';

export const apack: ESLint.Plugin = {
  rules: { 'button-has-name': buttonHasName, 'theme-classes': themeClasses, 'theme-colors': themeColors },
};
