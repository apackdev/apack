// The skills Codex finds: the user's own, those that come with it, and those of the folder it works in.
import { calledIn } from '../../own-command.ts';
import type { TurnInput } from '../../provider.ts';
import type { AppServer } from './app-server.ts';
import type { CodexSkill, UserInput } from './protocol.ts';

/** Those it finds as it works in `cwd`, read anew: one may have been written since it last looked */
export async function skillsAt(server: AppServer, cwd: string): Promise<CodexSkill[]> {
  const { data } = await server.request('skills/list', { cwds: [cwd], forceReload: true });
  return data.flatMap(({ skills = [] }) => skills);
}

/**
 * What the user said, as Codex is told it. One that calls a skill by a slash and its name, as the chat lists them, has its sign
 * for that in the place of the slash, and the skill comes with it. Codex looks for its sign in all that it is told, so that alone
 * would do; with the skill there too, it is the very one that was looked up here
 */
export async function saidTo(
  server: AppServer,
  { text, composed, cwd }: Pick<TurnInput, 'text' | 'composed' | 'cwd'>,
): Promise<{ text: string; skill?: UserInput }> {
  const called = composed ? undefined : calledIn(text);
  const skill = called && (await skillsAt(server, cwd)).find(({ name, enabled }) => enabled && name === called.name);
  if (!called || !skill) return { text };
  const { name, path } = skill;
  return { text: `$${name} ${called.words}`.trimEnd(), skill: { type: 'skill', name, path } };
}
