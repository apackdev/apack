import type { Component } from 'vue';
import { Bell, CircleAlert, CircleCheck, CircleHelp, Hourglass, KeyRound, ShieldQuestion } from 'lucide-vue-next';
import type { AttentionReason } from '@apackdev/sdk/define';

/** What each reason looks like */
export const REASONS: Record<AttentionReason, { readonly icon: Component; readonly tone: string }> = {
  permission: { icon: ShieldQuestion, tone: 'text-warning' },
  question: { icon: CircleHelp, tone: 'text-warning' },
  auth: { icon: KeyRound, tone: 'text-warning' },
  waiting: { icon: Hourglass, tone: 'text-warning' },
  error: { icon: CircleAlert, tone: 'text-danger' },
  done: { icon: CircleCheck, tone: 'text-success' },
  notice: { icon: Bell, tone: 'text-info' },
};
