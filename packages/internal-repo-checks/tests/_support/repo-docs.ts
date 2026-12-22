/**
 * The Markdown written for a reader of this repo, which two checks read: `doc-links` all of it, and `guide-names`
 * the part that says how the code is today.
 */
import { repoFiles } from './repo-files.ts';

/** A guide by its name, wherever it sits */
const NAMED_GUIDE = /(^|\/)(CLAUDE|README|TYPED-EARS)\.md$/;

/**
 * Everything under `docs/`, the root's own Markdown, and every `CLAUDE.md` and `README.md`.
 *
 * **Not content written into the app.** A pack's content sources and the fixture packs' are Markdown too, and their
 * links mean something else: a library document's `media/pic.png` is resolved by the media store against the written
 * tree, not by this checkout's directory layout. A `CLAUDE.md` among them is still a guide.
 */
export const repoDocs = (): string[] =>
  repoFiles('*.md')
    .filter((file) => file.startsWith('docs/') || !file.includes('/') || NAMED_GUIDE.test(file))
    .filter((file) => !file.includes('/fixtures/') && (!file.includes('/content/') || file.endsWith('/CLAUDE.md')));

/**
 * The documents that describe the repo as it is, so a name in one is a claim about the code now. A plan, a goal or an
 * issue names what is not there yet, and the archive, an evidence record, a prompt and the changelog what was there
 * when they were written.
 */
export const liveGuides = (): string[] =>
  repoDocs()
    .filter((file) => file !== 'CHANGELOG.md')
    .filter((file) => !/^docs\/(archive|plans|goals|issues|deferred)\//.test(file))
    .filter((file) => !/^docs\/references\/(evidence|prompts)\//.test(file));
