// The way through the app that somebody new is taken: what is shown, in which order, and what is said of it. What the agents
// do meanwhile is in `be/stand-in.ts`.
import { formatShortcut, primaryModifierIsMeta } from '@apackdev/sdk/utils/pure';
import { ask } from '#generated/events.ts';
import { AT_WORK, FLOW, MOON, PAGE, SAID, SEARCH } from '../story.ts';
import { button, holding, named, part, row, type Find } from './find.ts';
import type { Hand } from './hand.ts';

export interface Caption {
  title: string;
  text: string;
  /** What it is about, which has a ring around it */
  about: Find;
}

export interface Guide extends Pick<Hand, 'pointAt' | 'press' | 'type' | 'strike'> {
  /** Says in a few words what comes now, which is then done */
  begin(words: string): Promise<void>;
  /** Says something of what is there, and leaves the time to read it */
  say(caption: Caption): Promise<void>;
  /** Settles once something is there */
  see(find: Find): Promise<unknown>;
}

export interface Chapter {
  name: string;
  play(guide: Guide): Promise<void>;
}

/** What the card says before the app begins to move, and once it is through */
export const START = {
  title: 'Let me show you around',
  text: "I'll drive, and you watch: several agents at once, a way back when one gets it wrong, and work that gets done without you.\n\nIt takes a little over a minute. This is a copy of apack with made-up work and stand-in agents. Your own files, keys and agents aren't touched.",
};
export const END = {
  title: "That's apack",
  text: "Now it's your turn. Open a folder in your own apack, and give Claude Code or Codex something to do. There's an editor, terminals, source control and a browser in it, too.\n\nOr look around in here first. Nothing in this copy is real, and it is deleted when you close it.",
};

const dialog = part('[role="dialog"]:not([aria-label="Tour"])');
const board = named('main [role="radiogroup"] label', 'Board');
const atWork = 'section[aria-label="In Progress"]';
const said = (words: string) => holding('[data-message-id] > *', words);
const inToolbar = (name: string) => named('nav[aria-label="Views"] button', name);
const goesTo = (agent: string) => named('[aria-label="Agent and mode"] button', agent);
const startsWith = (words: string) => new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

const ENTER = { key: 'Enter', code: 'Enter' };
const SEARCH_KEYS = { key: 'k', code: 'KeyK', [primaryModifierIsMeta() ? 'metaKey' : 'ctrlKey']: true };

/** Looks for something everywhere at once, and opens what is found */
async function findAndOpen({ strike, press, type, see }: Guide, words: string, found: Find): Promise<void> {
  await strike(SEARCH_KEYS);
  await see(part('[role="combobox"]'));
  await type(words);
  await press(found);
}

export const CHAPTERS: Chapter[] = [
  {
    name: 'Several at once',
    async play({ begin, press, say }) {
      await begin('First, some work for three agents');
      await press(board);
      for (const { thread: threadId, agent, request: text } of AT_WORK) await ask('agents', 'send', { threadId, agent, text, plan: false });
      await say({
        title: 'Three agents at work',
        text: "Two are Claude Code, one is Codex. You don't have to watch them.",
        about: part(atWork),
      });
    },
  },
  {
    name: 'A way back',
    async play({ begin, press, say }) {
      await begin("Let's see how the search went");
      await press(row(startsWith(SEARCH.topic)));
      // Without Git there is no copy of the files as they were
      const git = await ask('sourceControl', 'checkGit', {});
      if (git.ok && 'problem' in git.value) return;
      // What it changed is shown as soon as it is done
      await say({
        title: 'It got this one wrong',
        text: "Asked to fix the search, it changed the town's name instead.",
        about: holding('main .view-line', 'Malaga'),
      });
      await begin("I'll take that back");
      await press(button('Undo changes'));
      await say({
        title: 'The whole turn is undone',
        text: 'One click, and every file is as it was before.',
        about: holding('main p', 'Undone.'),
      });
    },
  },
  {
    name: 'The other agent',
    async play({ begin, press, type, strike, say, see }) {
      await begin('Now Codex may try');
      await press(goesTo('Claude Code'));
      await press(named('[role^="menuitem"]', 'Codex'));
      // A menu does what was chosen once it has closed. Sent before that, the message would go to the first agent
      await see(goesTo('Codex'));
      await press(part('form[aria-label="New message"] .ProseMirror'));
      await type(SEARCH.instead);
      await strike(ENTER);
      await say({
        title: 'Same thread, other agent',
        text: 'Codex was told all that was said before. You explain nothing twice.',
        about: said(SEARCH.begins),
      });
    },
  },
  {
    name: 'What needs you',
    async play({ begin, press, say }) {
      await begin('Another one is asking for you');
      await press(button(/^Needs you: \d+ waiting/));
      await say({
        title: 'This one needs you',
        text: 'Whatever waits for you is behind this bell: a question, a permission, a failed flow.',
        about: dialog,
      });
      await begin("I'll answer it");
      await press(named('[role="dialog"] button', startsWith(MOON.topic)));
      await press(button(MOON.answer));
    },
  },
  {
    name: 'What was said',
    async play(guide) {
      await guide.begin('Why is Brest at 4.13 m again?');
      await findAndOpen(guide, SAID.search, holding('[role="option"]', SAID.holds));
      await guide.pointAt(said(SAID.holds));
      await guide.say({
        title: 'It was said three weeks ago',
        text: `${formatShortcut('cmd+k')} finds what was said in any thread, and opens it right there.`,
        about: said(SAID.holds),
      });
    },
  },
  {
    name: 'By itself',
    async play(guide) {
      const { begin, press, type, say } = guide;
      await begin('Now for what runs without you');
      await ask('flows', 'setEnabled', { id: FLOW.id, enabled: true });
      await findAndOpen(guide, FLOW.search, row(startsWith(FLOW.label)));
      await say({
        title: 'This is a flow',
        text: `It runs when something happens. This one has an agent answer each page tagged “${PAGE.tag}”.`,
        about: named('main button', FLOW.begins),
      });
      await begin('And here is a page with a question');
      await press(inToolbar('Pages'));
      await press(row(startsWith(PAGE.title)));
      await begin(`I only tag it “${PAGE.tag}”`);
      await press(button('Add tags'));
      await type(PAGE.tag);
      await press(row(`Add “${PAGE.tag}”`));
      await press(button(startsWith(`Answer to ${PAGE.title}`)));
      await say({
        title: 'There is the answer',
        text: 'I only added the tag. A commit, or nine in the morning, can start a flow too.',
        about: holding('main .ProseMirror', 'and nowhere before'),
      });
    },
  },
  {
    name: 'Meanwhile',
    async play({ begin, press, say }) {
      await begin('And the three from the start?');
      await press(inToolbar('Threads'));
      await press(board);
      await say({
        title: 'All three have finished',
        text: 'They needed one answer and one correction. Dragging them to Done is up to you.',
        about: part(`${atWork}:has([role="treeitem"], [role="option"]):not(:has([aria-label="Working"]))`),
      });
    },
  },
];
