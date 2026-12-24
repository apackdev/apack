// Going back to a message of the user's: what becomes of it and of what came after, as the user is asked before it is done.
import type { Component } from 'vue';
import { FileCode2, Sparkles, Undo2 } from 'lucide-vue-next';

export type TurnBack = 'revert' | 'restore' | 'summarize';

interface Way {
  /** What it is called where it is chosen */
  label: string;
  icon: Component;
  /** What the user is asked, and what they answer when it is to be done */
  title: string;
  text: string;
  action: string;
}

export const TURN_BACK: Record<TurnBack, Way> = {
  revert: {
    label: 'Revert',
    icon: Undo2,
    title: 'Revert this conversation?',
    text: "This message and everything after it will be removed. This can't be undone.",
    action: 'Revert',
  },
  restore: {
    label: 'Revert and restore files',
    icon: FileCode2,
    title: 'Revert this conversation and its files?',
    text: "This message and everything after it will be removed, and the files the agent has changed since will be restored. This can't be undone.",
    action: 'Revert',
  },
  summarize: {
    label: 'Summarize from here',
    icon: Sparkles,
    title: 'Summarize from here?',
    text: 'The agent replaces this message and everything after it with a summary, which you can expand to see them. Earlier messages stay as they are.',
    action: 'Summarize',
  },
};
