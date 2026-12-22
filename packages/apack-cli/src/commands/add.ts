import { findPackRoot } from '../utils';
import { refuseUndeclaredArgs, type CommandArgs } from '../command-args.ts';

/** Each entity's scaffold, and what it takes beside the name of the thing being added */
const ENTITIES: Record<string, CommandArgs & { load: () => Promise<(args: string[], root: string) => Promise<void>> }> = {
  'feature':    { flags: ['--system-only'], values: ['--description', '--label', '--icon', '--designation'], load: async () => (await import('./add/feature')).addFeature },
  'step':       { flags: ['--trigger'], load: async () => (await import('./add/step')).addStep },
  'artifact':   { values: ['--icon'], load: async () => (await import('./add/artifact')).addArtifact },
  'block':      { flags: ['--input'], load: async () => (await import('./add/block')).addBlock },
  'action':     { values: ['--category'], load: async () => (await import('./add/action')).addAction },
  'prompt':     { load: async () => (await import('./add/prompt')).addPrompt },
  'flow':       { load: async () => (await import('./add/flow')).addFlow },
  'command':    { values: ['--placeholder', '--document', '--folder'], load: async () => (await import('./add/command')).addCommand },
  'document':   { values: ['--content', '--section', '--folder', '--tag'], load: async () => (await import('./add/document')).addDocument },
  'service':    { values: ['--feature'], load: async () => (await import('./add/service')).addService },
  'migration':  { flags: ['--app'], values: ['--version'], load: async () => (await import('./add/migration')).addMigration },
};

const USAGE = `
Usage: apack pack add <entity> <name> [options]

Entities:
  feature <name>     Feature (system + surface, or --system-only)
  step <type>        Flow step definition
  artifact <type>    Artifact viewer
  block <type>       Message block component
  action <name>      An action
  prompt <name>      A prompt
  flow <name>        A flow
  command <name>     A chat slash command
  document <name>    A library document
  service <name>     Service module
  migration          Version-targeted migration

Options vary by entity. Run "apack pack add <entity> --help" for details.
`.trim();

export async function add(args: string[]) {
  const entity = args[0];

  if (!entity || entity === '--help' || entity === '-h') {
    console.log(USAGE);
    return;
  }

  const scaffold = ENTITIES[entity];
  if (!scaffold) {
    console.error(`Unknown entity: ${entity}`);
    console.log(USAGE);
    process.exit(1);
  }

  const rest = args.slice(1);
  // An entity's help reads no pack, so it answers outside one
  const help = rest.includes('--help') || rest.includes('-h');
  if (!help) refuseUndeclaredArgs(rest, { ...scaffold, words: 1 }, `apack pack add ${entity}`);
  const root = help ? process.cwd() : findPackRoot(process.cwd());
  await (await scaffold.load())(rest, root);
}
