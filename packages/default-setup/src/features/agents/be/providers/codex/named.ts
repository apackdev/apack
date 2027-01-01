// What a repository names that Codex goes by unasked once the repository is taken for trusted, and what a thread is told of that.
// Codex takes one for trusted by itself where a thread may write in it, and writes that down for its user, unless it is told.
// So every thread is told (`threads.ts`). What is named it is asked for, with nothing of it started. What it asks about all the
// same, or gives no more than the thread has, is left out: a hook of a repository's, and an agent.
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { readText } from '#features/code/be/utils/file-text.ts';
import { realPathOf } from '#features/code/be/utils/real-path.ts';
import { checkoutOf, foldersFrom } from '#features/sourceControl/be/checkout.ts';
import { asWritten, isObject, namesIn, ofServers, ofSetting } from '../../named.ts';
import type { SessionInput } from '../../provider.ts';
import type { NamedByRepository } from '../../types.ts';
import { connect, type AppServer } from './app-server.ts';
import type { ConfigLayer } from './protocol.ts';

/**
 * What a repository may set that runs nothing and allows nothing: words for the model, which one answers, how that is shown, and
 * what the app says itself for each thread. A key that isn't here is named, whatever it says. The folders that it lets Codex
 * write in are added to those the app says (`sandbox_workspace_write`), so they are no such thing
 */
const HARMLESS = namesIn(`
  model model_context_window model_auto_compact_token_limit model_reasoning_effort model_reasoning_summary model_verbosity
  review_model plan_mode_reasoning_effort personality service_tier developer_instructions compact_prompt tool_output_token_limit
  project_doc_fallback_filenames project_doc_max_bytes agents hooks tui history file_opener hide_agent_reasoning
  show_raw_agent_reasoning approvals_reviewer sandbox_mode web_search
`);

/** What it says of a layer that its user has said not to trust, in words that it keeps for others to know that by */
const DISTRUSTED = 'is marked as untrusted in the effective configuration';
const isDistrusted = ({ disabledReason }: ConfigLayer) => disabledReason?.includes(DISTRUSTED) ?? false;

type ProjectLayer = ConfigLayer & { folder: string };

interface Project {
  /** The folders of a repository that have something for Codex, with what they set */
  layers: ProjectLayer[];
  /** The folders, of this repository or another, that its user has said to trust or not */
  said: string[];
  /** Whether a thread asks before it does what its sandbox does not allow, as its user has it, whatever the repository says of that */
  approvalPolicy: unknown;
}

/**
 * What is set where a thread works, file by file, beginning with the one that goes before the others. What a repository sets is
 * there where that is trusted, by the app and by what its user has told Codex. Without a folder it is the user's alone
 */
export async function layersIn(
  server: AppServer,
  folder: Pick<SessionInput, 'cwd' | 'trustsRepository'> | undefined,
): Promise<ConfigLayer[]> {
  const { layers } = await server.request('config/read', { ...(folder && { cwd: folder.cwd }), includeLayers: true });
  return (layers ?? []).filter((layer) =>
    layer.name.dotCodexFolder ? folder?.trustsRepository && !isDistrusted(layer) : !layer.disabledReason,
  );
}

async function readProject(server: AppServer, cwd: string): Promise<Project> {
  const { config, layers } = await server.request('config/read', { cwd, includeLayers: true });
  const all = layers ?? [];
  const usersOwn = all.find((layer) => !layer.name.dotCodexFolder && layer.config.approval_policy);
  return {
    layers: all.flatMap((layer) => (layer.name.dotCodexFolder ? [{ ...layer, folder: layer.name.dotCodexFolder }] : [])),
    said: isObject(config?.projects) ? Object.keys(config.projects) : [],
    approvalPolicy: usersOwn?.config.approval_policy ?? 'on-request',
  };
}

export async function namedIn(cwd: string): Promise<NamedByRepository[]> {
  const { layers } = await readProject(await connect(), cwd);
  const found = layers
    .filter((layer) => !isDistrusted(layer))
    .map(async ({ folder, config }) => [...namedInConfig(config, path.join(folder, 'config.toml')), ...(await rulesIn(folder))]);
  return (await Promise.all(found)).flat();
}

const namedInConfig = (config: Record<string, unknown>, file: string): NamedByRepository[] =>
  Object.entries(config)
    .filter(([key]) => !HARMLESS.has(key))
    .flatMap(([key, value]) => (key === 'mcp_servers' ? ofServers(value) : [ofSetting(key, value)]))
    .map((each) => ({ ...each, file }));

/** The files that say which commands it runs without asking, or outside its sandbox */
async function rulesIn(folder: string): Promise<NamedByRepository[]> {
  const rules = path.join(folder, 'rules');
  const files = (await fs.readdir(rules).catch(() => [])).filter((name) => name.endsWith('.rules')).map((name) => path.join(rules, name));
  const texts = await Promise.all(files.map(async (file) => ({ file, value: (await readText(file))?.trim() })));
  return texts.flatMap(({ file, value }) => (value ? [{ what: `Rules ${path.basename(file)}`, value: asWritten(value), file }] : []));
}

export interface RepositoryTrust {
  projects?: object;
  approvalPolicy?: unknown;
  /** What its files hold that a thread goes by as it is opened, and no later */
  files?: unknown[];
}

/**
 * Whether the repository is trusted, as a thread is told that: of each folder from its root to the one that is worked in, for
 * what is said of a folder goes before what is said of the root. What its user has told Codex of one of them holds, as long as
 * the thread is not to work without what the repository names. So does a no of a folder above, where Codex takes that for the
 * root by a mark that its user has given it; but it has to be said of these, for Codex would trust the repository by itself.
 *
 * In one that isn't trusted Codex would ask about every command and every change, whatever the thread may do by its settings,
 * and go on so once it is trusted. So it is told as well that they hold.
 */
export async function trustFor(
  server: AppServer,
  { cwd, trustsRepository }: Pick<SessionInput, 'cwd' | 'trustsRepository'>,
): Promise<RepositoryTrust> {
  const { layers, said, approvalPolicy } = await readProject(server, cwd);
  const folder = await realPathOf(cwd);
  const checkout = await checkoutOf(folder);
  const folders = [...foldersFrom(folder, checkout?.root ?? folder), ...layers.map((layer) => path.dirname(layer.folder))].map(keyOf);
  const known = new Set(said.map(keyOf));
  const isSaid = known.has(keyOf(checkout?.main ?? '')) || folders.some((each) => known.has(each));
  const isTrusted = trustsRepository && !layers.some(isDistrusted);
  const projects = Object.fromEntries(folders.map((each) => [each, { trust_level: isTrusted ? 'trusted' : 'untrusted' }]));
  if (!trustsRepository) return { projects, approvalPolicy };
  const files = await Promise.all(layers.map(async (layer) => [layer.folder, layer.config, await rulesIn(layer.folder)]));
  return { files, ...(!isSaid && { projects }) };
}

/** A folder as Codex writes it down: on Windows with small letters, but for those of other alphabets than English */
const keyOf = (folder: string): string =>
  process.platform === 'win32' ? folder.replaceAll(/[A-Z]/g, (letter) => letter.toLowerCase()) : folder;
