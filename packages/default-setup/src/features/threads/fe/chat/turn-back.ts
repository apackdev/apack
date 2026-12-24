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
    title: 'Revert conversation',
    text: "This message and all that came after it are removed. This can't be undone.",
    action: 'Revert',
  },
  restore: {
    label: 'Revert and restore files',
    icon: FileCode2,
    title: 'Revert conversation and files',
    text: "This message and all that came after it are removed, and the files changed since are put back as they were. This can't be undone.",
    action: 'Revert',
  },
  summarize: {
    label: 'Summarize from here',
    icon: Sparkles,
    title: 'Summarize conversation',
    text: 'What was said from this message on is summed up, and hidden under the summary. What came before stays as it is.',
    action: 'Summarize',
  },
};
