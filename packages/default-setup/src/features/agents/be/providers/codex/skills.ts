// The skills Codex finds: the user's own, those that come with it, and those of the folder it works in.
import { calledIn } from '../../own-command.ts';
import type { FoundSkills, SessionFolder, TurnInput } from '../../provider.ts';
import { connect, type AppServer } from './app-server.ts';
import type { CodexSkill, UserInput } from './protocol.ts';

/**
 * Those it goes by as it works in `cwd`, a repository's too, whether that is trusted or not. They are read anew, for one may have
 * been written since it last looked. Of two that have one name, it takes the first. Without a folder it looks in the one its
 * server is in, which is its user's own
 */
async function skillsAt(server: AppServer, cwd?: string): Promise<CodexSkill[]> {
  const { data } = await server.request('skills/list', { ...(cwd && { cwds: [cwd] }), forceReload: true });
  const found = data.flatMap(({ skills = [] }) => skills).filter(({ enabled }) => enabled);
  return found.filter(({ name }, index) => found.findIndex((each) => each.name === name) === index);
}

export async function skillsIn(folder: SessionFolder | undefined): Promise<FoundSkills> {
  const found = await skillsAt(await connect(), folder?.cwd);
  const skills = found.map(({ name, description, shortDescription, interface: shown }) => ({
    name,
    description: shown?.shortDescription ?? shortDescription ?? description,
  }));
  return { skills };
}

/**
 * What the user said, as Codex is told it. One that calls a skill by a slash and its name, as the chat lists them, has its sign
 * for that in the place of the slash, and the skill comes with it. Codex looks for its sign in all that a turn says, so that
 * alone would do; with the skill there too, it is the very one that was looked up here. Behind its sign a name ends at a space, so
 * one that has a space in it is left as it was typed, and the skill alone is what calls it
 */
export async function saidTo(
  server: AppServer,
  { text, composed, cwd }: Pick<TurnInput, 'text' | 'composed' | 'cwd'>,
): Promise<{ text: string; skill?: UserInput }> {
  // A path calls nothing, and no skill is looked for
  if (composed || !calledIn(text)) return { text };
  const said = text.slice('/'.length);
  const isCalled = ({ name }: CodexSkill) => said.startsWith(name) && /^(?:\s|$)/.test(said.slice(name.length));
  const [called] = (await skillsAt(server, cwd)).filter(isCalled).sort((one, other) => other.name.length - one.name.length);
  if (!called) return { text };
  const { name, path } = called;
  return { text: /\s/.test(name) ? text : `$${said}`, skill: { type: 'skill', name, path } };
}
