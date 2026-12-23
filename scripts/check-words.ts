#!/usr/bin/env node
// `npm run check:words`: no file, a document included, calls a surface a plugin. A feature's frontend half is a surface
// and its backend half a system. The word is left to whose own it is: ProseMirror, the bundlers, and the CLIs this app
// drives, whose names reach a command line, where a renamed one is a command that does not exist and nothing says so. So
// what is refused is not the word but the names that surfaces, and what packs add to the text editor, had when they were
// called plugins.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { treeFiles } from './lib/runner.ts';

const RETIRED = new RegExp(
  [
    String.raw`Plugin(?:Definition|Declaration|Scope|Pane|Router|Inbox|State|Event|Hotkey|Frontend|Catalog|Name|Binding|Schema|Registry|Entry|Visib)\w*`,
    String.raw`(?:Tiptap|Feature)Plugin`,
    String.raw`(?:[oO]pen|use|[bB]roadcastTo|[sS]endTo(?:Local)?|[aA]ctive|editor|tiptap)Plugins?`,
    String.raw`(?:sendTo|notify)PluginActor|getRegisteredPlugins|_pluginTargets`,
    String.raw`plugin(?:Ids?|Visibility|Bindings|Defaults|Popups|IsRunning)`,
    String.raw`[A-Z_]*PLUGINS?(?:_[A-Z_]+)?`,
    String.raw`__plugin_\w*`,
    'tiptap-plugins',
  ]
    .map((name) => String.raw`(?<![\w-])\w*${name}\b`)
    .join('|'),
);

/** `file:line: name` for each name of the kind in a file */
export function retiredNames(file: string, text: string): string[] {
  if (!/plugin/i.test(text)) return [];
  return text.split('\n').flatMap((line, at) => {
    const found = RETIRED.exec(line);
    return found ? [`${file}:${at + 1}: ${found[0]}`] : [];
  });
}

const isRead = (file: string) =>
  /\.([cm]?[jt]sx?|vue|json|sh|md)$/.test(file)
  // What was written of the names on their day, and the names of installed packages
  && !/^docs\/archive\/|^CHANGELOG\.md$|package-lock\.json$|(^|\/)check-words\.(spec\.)?ts$/.test(file);

if (import.meta.main) {
  const files = [...treeFiles(REPO_ROOT).keys()].filter(isRead);
  const found = files.flatMap((file) => retiredNames(file, fs.readFileSync(path.join(REPO_ROOT, file), 'utf8')));
  if (found.length > 0) console.log(`A feature's frontend half is a surface, not a plugin:\n${found.join('\n')}`);
  else console.log(`No surface is called a plugin in ${files.length} files`);
  process.exitCode = found.length > 0 ? 1 : 0;
}
