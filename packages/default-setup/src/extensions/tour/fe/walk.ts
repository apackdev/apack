// The way through the app that somebody new is taken: what is shown, in which order, and what is said of it. What the agents
// do meanwhile is in `be/stand-in.ts`.
import { formatShortcut } from '@apackdev/sdk/utils/pure';
import { ask } from '#generated/events.ts';
import { FLOW, MOON, PAGE, PLAN, REQUEST } from '../story.ts';
import { button, holding, named, part, row, type Find } from './find.ts';
import type { Hand } from './hand.ts';

export interface Caption {
  title: string;
  text: string;
  /** What it is about, which has a ring around it */
  about: Find;
}

export interface Guide extends Pick<Hand, 'press' | 'type'> {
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
  text: "I'll drive, and you watch. It takes about two minutes.\n\nPause stops me, and Next goes on sooner.\n\nThis is a copy of apack with made-up work and stand-in agents. Your own files, keys and agents aren't touched.",
};
export const END = {
  title: "That's apack",
  text: "Now it's your turn. In your own apack, open a folder and tell Claude Code or Codex what you need.\n\nOr look around in here first. Nothing in this copy is real, and it is deleted when you close it.",
};

const CHAT = 'section[aria-label="Chat"]';
const MESSAGE = 'form[aria-label="New message"]';
const chat = part(CHAT);
const main = part('main');
const dialog = part('[role="dialog"]:not([aria-label="Tour"])');
const inToolbar = (name: string) => named('nav[aria-label="Views"] button', name);
const inSettings = (name: string) => named('[data-settings-page] label', name);
const search = button('Search everything');
const searchField = part('[role="combobox"]');

export const CHAPTERS: Chapter[] = [
  {
    name: 'Threads',
    async play({ press, type, say }) {
      await press(named(`${CHAT} button`, /^New( thread)?$/));
      await say({
        title: 'Tell an agent what you need',
        text: 'Claude Code or Codex, whichever you use. A thread is a conversation with one of them, about one piece of work in one of your projects.',
        about: part(`${MESSAGE} > div`),
      });
      await press(part(`${MESSAGE} .ProseMirror`));
      await type(REQUEST);
      await press(button('Send'));
    },
  },
  {
    name: 'Plans',
    async play({ press, say, see }) {
      await see(button('Approve'));
      await see(holding('main', PLAN));
      await say({
        title: 'First it shows you a plan',
        text: 'A new thread starts in plan mode: the agent looks around, but changes nothing until you approve. If something is off, tell it what to change.',
        about: main,
      });
      await press(button('Approve'));
    },
  },
  {
    name: 'Agents',
    async play({ say, see }) {
      await say({
        title: 'Then it does the work',
        text: 'You see each step as it happens: what it reads, what it changes, what it runs. Write to it meanwhile, or stop it whenever you like.',
        about: chat,
      });
      await see(holding('[data-message-id]', 'All three tests pass'));
      // Another agent has something to do meanwhile, and will need an answer
      await ask('agents', 'send', { threadId: MOON.thread, text: MOON.request });
    },
  },
  {
    name: 'Code',
    async play({ press, say, see }) {
      // Without Git nothing says what changed, and there is nothing to show
      const git = await ask('sourceControl', 'checkGit', {});
      if (git.ok && 'problem' in git.value) return;
      await press(inToolbar('Code'));
      await press(button(/^Source control/));
      await press(holding('[role="treeitem"]', 'search.ts'));
      await see(part('.monaco-diff-editor .view-line'));
      await say({
        title: 'See exactly what changed',
        text: 'Every change is here, before and after, ready to commit. Code also has an editor, terminals and your pull requests.',
        about: main,
      });
    },
  },
  {
    name: 'Needs you',
    async play({ press, say }) {
      await press(button(/^Needs you: \d+ waiting/));
      await say({
        title: 'It tells you when it needs you',
        text: 'Another agent has a question. Whatever waits for you, in any thread, is behind this bell, so you can leave them to it.',
        about: dialog,
      });
      await press(named('[role="dialog"] button', /^Show the moon/));
      await press(button(MOON.answer));
    },
  },
  {
    name: 'Search',
    async play({ press, type, say, see }) {
      await press(search);
      await see(searchField);
      await type(PAGE.search);
      await see(row(new RegExp(`^${PAGE.title}`)));
      await say({
        title: `${formatShortcut('cmd+k')} finds everything`,
        text: 'Threads, files, pages, commands, settings. Type a few letters, and open what you see.',
        about: dialog,
      });
      await press(row(new RegExp(`^${PAGE.title}`)));
    },
  },
  {
    name: 'Pages',
    async play({ press, say, see }) {
      await see(holding('main .ProseMirror', PAGE.holds));
      await press(named('[role="separator"]', 'Resize main area'));
      await say({
        title: 'Keep what you know beside the work',
        text: 'Notes, designs and task lists are pages. They save as you type, and # puts one into a message, so that the agent reads it too.',
        about: main,
      });
    },
  },
  {
    name: 'Flows',
    async play({ press, type, say, see }) {
      await press(search);
      await see(searchField);
      await type('summarize my');
      await press(row(new RegExp(`^${FLOW}`)));
      await press(button('Run now'));
      await see(named('[role="status"]', /^Done/));
      await say({
        title: 'Let some of it happen by itself',
        text: 'A flow goes through its steps at a time you set, or when something happens. Turned on, this one asks an agent every weekday morning how your open threads stand. I just ran it by hand.',
        about: main,
      });
    },
  },
  {
    name: 'Settings',
    async play({ press, say }) {
      await press(button('Settings'));
      await press(inSettings('Light'));
      await say({
        title: 'Make it yours',
        text: 'Light or dark, your own shortcuts, what the toolbar shows. Threads, Code, Pages and Flows come in a pack, and you can add others or write your own.',
        about: main,
      });
      await press(inSettings('Dark'));
    },
  },
];
