// How a script's declarations are named between the window that adds them (`scripts.ts`) and the TypeScript worker that
// reads them (`renderer/src/boot/typescript-scripts.ts`), whose only word about them is a flat list of files.

/** Where the modules a script's scope reads from are kept, for every script */
const MODULES = 'script-modules:///';

/** The file of a module, by its specifier */
export const scriptModulePath = (specifier: string): string => `${MODULES}${specifier}.d.ts`;

/** The file of what the script in the model at `uri` may name. That it exists is what makes a model a script. */
export const scriptScopePath = (uri: string): string => `${uri}.scope.d.ts`;

/** Whether a file declares something for a script, and so is nothing to any other file */
export const isScriptDeclaration = (path: string): boolean => path.startsWith(MODULES) || path.endsWith('.scope.d.ts');
