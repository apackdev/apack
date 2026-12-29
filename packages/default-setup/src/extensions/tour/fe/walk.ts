// The way through the app that somebody new is taken: what is shown, in which order, and what is said of it. What the agents
// do meanwhile is in `be/stand-in.ts`.
import { formatShortcut } from '@apackdev/sdk/utils/pure';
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

export interface Guide extends Pick<Hand, 'press' | 'type'> {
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
  text: "You know how to talk to an agent, so I'll leave that out. This is about the rest: several of them at once, a way back when one gets it wrong, and work that gets done without you.\n\nI'll drive, and you watch. It takes about two and a half minutes. Pause stops me, and Next goes on sooner.\n\nThis is a copy of apack with made-up work and stand-in agents. Your own files, keys and agents aren't touched.",
};
export const END = {
  title: "That's apack",
  text: "Now it's your turn. In your own apack, open a folder and give Claude Code or Codex something to do.\n\nThere is more to find: an editor, terminals, Source control with your pull requests, a browser. Or look around in here first. Nothing in this copy is real, and it is deleted when you close it.",
};

const MESSAGE = 'form[aria-label="New message"]';
const chat = part('section[aria-label="Chat"]');
const main = part('main');
const dialog = part('[role="dialog"]:not([aria-label="Tour"])');
const board = named('main [role="radiogroup"] label', 'Board');
const inToolbar = (name: string) => named('nav[aria-label="Views"] button', name);
const goesTo = (agent: string) => named('[aria-label="Agent and mode"] button', agent);
const startsWith = (words: string) => new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

/** Looks for something everywhere at once, and opens what is found */
async function findAndOpen({ press, type, see }: Guide, words: string, found: Find): Promise<void> {
  await press(button('Search everything'));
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
        text: "Each has a thread of its own: two are Claude Code, one is Codex. A dot that moves is an agent at work. You don't have to watch any of them.",
        about: main,
      });
    },
  },
  {
    name: 'What needs you',
    async play({ begin, press, say }) {
      await begin('One of them is asking for you');
      await press(button(/^Needs you: \d+ waiting/));
      await say({
        title: 'This one needs you',
        text: "It can't go on without an answer. Whatever waits for you, anywhere in the app, is behind this bell: a question, a permission, a terminal, a flow that failed.",
        about: dialog,
      });
      await begin("I'll answer it");
      await press(named('[role="dialog"] button', startsWith(MOON.topic)));
      await press(button(MOON.answer));
    },
  },
  {
    name: 'A way back',
    async play({ begin, press, say, see }) {
      await begin("Let's see how the search went");
      await press(board);
      await press(row(startsWith(SEARCH.topic)));
      // Without Git there is no copy of the files as they were
      const git = await ask('sourceControl', 'checkGit', {});
      if (git.ok && 'problem' in git.value) return;
      await press(button(/^View changes/));
      await press(row(startsWith(SEARCH.shows)));
      await see(holding('main .view-line', 'Malaga'));
      await say({
        title: 'It got this one wrong',
        text: "It was asked to fix the search. It took the accent out of the town's name instead.",
        about: main,
      });
      await begin("I'll take that back");
      await press(button('Undo changes'));
      await see(holding('main', 'Undone.'));
      await say({
        title: 'The whole turn is undone',
        text: 'One click, and every file is as it was before, however many there were. Where one may hold work of your own, you are asked first.',
        about: main,
      });
    },
  },
  {
    name: 'The other agent',
    async play({ begin, press, type, say, see }) {
      await begin('Now Codex may try');
      await press(goesTo('Claude Code'));
      await press(named('[role^="menuitem"]', 'Codex'));
      // A menu does what was chosen once it has closed. Sent before that, the message would go to the first agent
      await see(goesTo('Codex'));
      await press(part(`${MESSAGE} .ProseMirror`));
      await type(SEARCH.instead);
      await press(button('Send'));
      await say({
        title: 'Same thread, other agent',
        text: 'Codex was told all that was said before, so you explain nothing twice. You can also have one agent check what the other did.',
        about: chat,
      });
    },
  },
  {
    name: 'What was said',
    async play(guide) {
      await guide.begin('Why is Brest at 4.13 m again?');
      await findAndOpen(guide, SAID.search, holding('[role="option"]', SAID.holds));
      await guide.say({
        title: 'It was said three weeks ago',
        text: `${formatShortcut('cmd+k')} finds what was said in any thread, and opens it at that very answer. It finds your files, pages and settings, too.`,
        about: holding('[data-message-id]', SAID.holds),
      });
    },
  },
  {
    name: 'By itself',
    async play(guide) {
      const { begin, press, type, say, see } = guide;
      await begin('Now for what runs without you');
      await findAndOpen(guide, FLOW.search, row(startsWith(FLOW.label)));
      await press(named('main label', 'Enabled'));
      await say({
        title: 'This is a flow',
        text: `It goes through its steps when something happens, or at a time you set. This one comes with apack: tag a page “${PAGE.tag}”, and an agent answers it. I just turned it on.`,
        about: main,
      });
      await begin('And here is a page with a question');
      await findAndOpen(guide, PAGE.title, row(startsWith(PAGE.title)));
      await begin(`I only tag it “${PAGE.tag}”`);
      await press(button('Add tags'));
      await type(PAGE.tag);
      await press(row(`Add “${PAGE.tag}”`));
      await press(button(startsWith(`Answer to ${PAGE.title}`)));
      await see(holding('main .ProseMirror', 'and nowhere before'));
      await say({
        title: 'There is the answer',
        text: 'I only put a tag on the page. The flow saw it, gave the page to an agent, and put the answer underneath. Others can wait for an agent that fails, a commit, or nine in the morning.',
        about: main,
      });
    },
  },
  {
    name: 'Meanwhile',
    async play({ begin, press, say, see }) {
      await begin('And the three from the start?');
      await press(inToolbar('Threads'));
      await press(board);
      await see(part('section[aria-label="In Progress"]:has([role="treeitem"], [role="option"]):not(:has([aria-label="Working"]))'));
      await say({
        title: 'All three have finished',
        text: 'I gave one answer and one correction. The rest went on while we were looking at something else. A thread is done once you say so, and drag it to that column.',
        about: main,
      });
    },
  },
];
