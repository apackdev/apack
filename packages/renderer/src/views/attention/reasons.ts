import type { Component } from 'vue';
import { CircleAlert, CircleCheck, CircleHelp, Hourglass, KeyRound, ShieldQuestion } from 'lucide-vue-next';
import type { AttentionReason } from '@apackdev/sdk/define';

/** What each reason looks like, and what it says before the item's own words */
export const REASONS: Record<AttentionReason, { readonly icon: Component; readonly tone: string; readonly says: string }> = {
  permission: { icon: ShieldQuestion, tone: 'text-warning', says: 'Needs permission' },
  question: { icon: CircleHelp, tone: 'text-warning', says: 'Has a question' },
  auth: { icon: KeyRound, tone: 'text-warning', says: 'Needs you to sign in' },
  waiting: { icon: Hourglass, tone: 'text-warning', says: 'Waiting on you' },
  error: { icon: CircleAlert, tone: 'text-danger', says: 'Failed' },
  done: { icon: CircleCheck, tone: 'text-success', says: 'Finished' },
};
