// What both fake agents share: the script they act out, which is written in the message they are sent, and the
// journal of what they were started with and told. In a recording of the real programs their model acts it out, as far as a
// model can (`real-agents/play.ts`): it can not have them `wonder`, `confide`, `mumble` or `die`, and has nothing refused in
// the middle of what it says, so `again`, `shorten` and `fail` come first there, or after a tool.
//
// A message is steps joined by ` then `, so a spec says in one line what the agent does with it:
//
//   say <words>                      streams the words
//   think <words>                    streams them as its thinking
//   read <file>                      uses a tool that needs nobody's permission. Claude Code asks where the file is outside its
//                                    folders
//   fetch <address> & <address> …    asks to read the pages, all at once (Claude Code alone); no network is reached
//   run <command> & <command> …      asks to run the commands, all at once, and says each ran; nothing is run. One that
//                                    begins with `dangerously` it asks about whatever it is set to
//   write <file> <words>             writes the file with its tool, asking first where its settings say to; and where it is
//                                    git's, or outside its folder, unless it may do anything
//   make <file> <words>              has a command write the file, which says nothing of what it wrote
//   ask <question>? <option>, …      asks the user, and says what they chose
//   wonder <question>? <option>, …   asks the user, and goes on without an answer at `release('wonder')`
//   confide <what>                   asks for a secret and where it is for, and says which it was given (Codex alone)
//   delegate <step>                  has an agent of its own do the step, a `read`, `run` or `write`, which asks as it does
//                                    itself. Codex waits for that, and Claude Code goes on; once it is done its model is asked
//                                    again, which says what came after the last step that took a tool
//   hear                             ends the reply, and goes on with the next step once it hears what came of an agent or of
//                                    a command that it left running (Claude Code alone)
//   plan <words>                     hands over a plan; what follows is done once it is approved
//   wait <name>                      goes on once the spec says so (`release`)
//   recall                           says every message its session holds, which a fork or a revert has cut, but for what the app
//                                    told it above one. To the model of a real Codex that is a message too, and it says it
//   look                             says what images the message came with, and which files it put in the place of an `@`
//   rules <words> & <words> …        says which of these it was told of: by its instructions, by a skill, or by its user beside
//                                    a script
//   again <status>                   has no answer of its model but that HTTP status, or `nothing`, and says that it asks again
//   shorten                          shortens the conversation by itself, which takes until `release('shorten')`
//   mumble                           says and asks what nobody can read, as another version of it might, and goes on once
//                                    what it asked is answered
//   fail <words>                     ends the turn as one that failed
//   die                              ends its process with the turn unfinished
//   use <Tool> <input>               uses any tool of a real program, with an input in JSON. Both fakes have that of a server
//                                    which wants a name of its user, `mcp__asker__wants`, and the fake Codex another, which it
//                                    asks about: `mcp__asker__plain`. The fake Claude Code has `EnterPlanMode`, with which it
//                                    plans without being told to; `Agent`, whose prompt is a script too; and `Bash` for what
//                                    is to be left running, such as `hold <name>`, a command that is over once the spec says so
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The folder the fakes were installed in: their journal, and the files `release` leaves */
export const HOME = path.dirname(fileURLToPath(import.meta.url));

const VERBS = new Set(
  'say think read fetch run write make ask wonder confide delegate hear plan wait recall look rules again shorten mumble fail die use'.split(
    ' ',
  ),
);

/** Between two words of a reply: long enough for them to arrive apart, short enough for nobody to wait on */
const WORD_MS = 5;

/** The lines of a message, each without the name that Codex is handed a skill by: `$tidy` */
const linesOf = (text) => text.split('\n').map((line) => line.trim().replace(/^\$\S+ /, ''));
const isScript = (line) => line.split(' then ').every((step) => VERBS.has(step.trim().split(' ')[0]));

/** The last line of a message that is a script: the app puts what was said before, and the files attached, above it */
export const scriptIn = (text) => linesOf(text).findLast(isScript);

/** What a message has the agent do. One that is no script is answered with what was heard */
export function stepsIn(text) {
  const script = scriptIn(text);
  if (script === undefined) return [{ verb: 'say', words: `I heard: ${text.trim().split('\n').at(-1)}` }];
  return script.split(' then ').map((step) => {
    const [verb, ...words] = step.trim().split(' ');
    return { verb, words: words.join(' ') };
  });
}

/** A `write` step's file and what goes in it */
export function fileIn(words, cwd) {
  const [file, ...content] = words.split(' ');
  return { file: path.resolve(cwd, file), content: `${content.join(' ')}\n` };
}

/** Whether a command is one of those that no setting has an agent run unasked: it may take what can't be brought back */
export const isGrave = (command) => command.startsWith('dangerously');

/** Where a file is for an agent that works in `folders`: in one of them, in what git keeps there, or in none */
export function placeOf(file, folders) {
  const places = folders.map((folder) => path.relative(folder, file));
  const within = places.find((place) => !place.startsWith('..') && !path.isAbsolute(place));
  if (within === undefined) return 'outside';
  return within.split(path.sep)[0] === '.git' ? 'git' : 'inside';
}

/** Whether it is a version without this request (`forget`) */
export const isForgotten = (what) => fs.existsSync(path.join(HOME, 'forgotten', what.replaceAll('/', '-')));

/** An option that it is started with and has no idea of */
export const unknownIn = (args) => args.find((arg) => arg.startsWith('--') && isForgotten(arg));

/** The version it is: `own`, unless it is to be another */
export const versionOr = (own) => {
  const file = path.join(HOME, 'version');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : own;
};

/** An `ask` step's question and its options */
export function questionIn(words) {
  const [question, options = ''] = words.split('? ');
  return {
    question: `${question.replace(/\?$/, '')}?`,
    options: options
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  };
}

/** What `look` says of the images a message came with, each by its kind and its bytes, and of `files` that were read for it */
export function sightOf(images, files = []) {
  const seen = images.map(({ mimeType, data }) => `${mimeType} of ${Buffer.from(data, 'base64').length} bytes`);
  return `I was shown: ${[...seen, ...files].join(', ') || 'nothing'}`;
}

/** What `rules` says: which of the `words` stand in the instructions it was given, or in what its user told it but for the scripts */
export function knownOf(words, instructions = '', messages = []) {
  const told = [instructions, ...messages.flatMap(linesOf).filter((line) => !isScript(line))];
  const known = words.split(' & ').filter((each) => told.some((text) => text.includes(each)));
  return `My rules: ${known.join(', ') || 'none'}`;
}

/** What says what a skill, a command or an agent is, at the start of its file */
const HEADER = /^---\n([^]*?)\n---\n/;

/** The fields of a text in YAML, those within others too */
const fieldsOf = (yaml) => Object.fromEntries([...yaml.matchAll(/^ *([\w-]+): (.+)$/gm)].map(([, field, value]) => [field, value]));

export const headerOf = (file) => fieldsOf(HEADER.exec(fs.readFileSync(file, 'utf8'))?.[1] ?? '');

/** Those of a file, which has none where it isn't there */
export const fieldsIn = (file) => (fs.existsSync(file) ? fieldsOf(fs.readFileSync(file, 'utf8')) : {});

/** What it says below that */
export const textOfSkill = (file) => fs.readFileSync(file, 'utf8').replace(HEADER, '');

export function note(entry) {
  fs.appendFileSync(path.join(HOME, 'journal.jsonl'), `${JSON.stringify({ pid: process.pid, ...entry })}\n`);
}

/** Every line of what the app writes to this process, noted as it comes */
export function readLines(onLine, onEnd) {
  let rest = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const message = JSON.parse(line);
      note({ told: message });
      onLine(message);
    }
  });
  process.stdin.on('end', onEnd);
}

/** Says a line to the app. What it is, a real agent was recorded to say, or to have written down (`recorded-agents.ts`) */
export function emit(message) {
  note({ said: message });
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

/** Prints its answer to the one thing it was started for, and ends */
export function print(text, code = 0) {
  note({ printed: text });
  process.stdout.write(`${text}\n`, () => process.exit(code));
}

/** Says what is a line, and nothing that anybody could read */
export const mumble = () => process.stdout.write('null\n');

const after = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The words of a reply, one at a time, until `signal` aborts */
export async function* wordsOf(text, signal) {
  for (const word of text.split(/(?<= )/)) {
    await after(WORD_MS);
    if (signal?.aborted) return;
    yield word;
  }
}

/** Waits for the spec to `release(name)`, or for `signal` to abort. It looks less often the longer that takes, for looking is work too: a wait in vain is to be found idle */
export async function released(name, signal) {
  for (let looks = 1; !signal?.aborted && !fs.existsSync(path.join(HOME, 'released', name)); looks++) await after(10 + looks / 2);
}

/** A tool's file written, and what it held before, which a rewind puts back */
export function writeFile({ file, content }) {
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return before;
}

/** Reads what a one-shot asks, and `says` what the spec left for it, or that it was asked. Or why the model `refuses` to, where the spec has it so */
export async function oneShotAnswer() {
  let asked = '';
  // Or a letter that is cut in two by where a piece of it ends would be lost
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) asked += chunk;
  note({ asked });
  const left = (name) => {
    const file = path.join(HOME, name);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  };
  return { refuses: left('one-shot-refusal'), says: left('one-shot-answer') ?? 'chore: a one-shot answer' };
}
