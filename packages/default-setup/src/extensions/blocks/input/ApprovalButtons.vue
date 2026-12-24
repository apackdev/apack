<template>
  <div v-if="disabled && response" class="space-y-1">
    <GivenAnswer v-if="given" :is-no="!given.approved">{{ given.approved ? 'Approved' : 'Denied' }}</GivenAnswer>
    <GivenAnswer v-else :response="response" />
    <p v-if="given?.reason" class="whitespace-pre-wrap break-words pl-5 text-sm text-fg-muted">{{ given.reason }}</p>
  </div>
  <div v-else class="space-y-3" :class="(requireReason || allowReason) && 'w-[480px] max-w-full'">
    <TextArea
      v-if="requireReason || allowReason"
      v-model="reason"
      label="Reason"
      :hint="requireReason ? 'Required' : undefined"
      :rows="reasonRows"
      :placeholder="reasonPlaceholder"
      :disabled="disabled"
    />
    <Checkbox
      v-if="autoAcceptOption && !options?.length"
      v-model="acceptsEdits"
      label="Auto-accept file edits for session"
      :disabled="disabled"
    />
    <div class="flex flex-wrap gap-2">
      <Button
        v-for="(choice, index) in choices"
        :key="index"
        v-bind="LOOKS[choice.variant] ?? LOOKS.neutral"
        :disabled="disabled || (requireReason && !reason.trim())"
        @click="answer(choice)"
        >{{ choice.label }}</Button
      >
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Button from '@apackdev/ui/design/Button';
import Checkbox from '@apackdev/ui/design/Checkbox';
import TextArea from '@apackdev/ui/design/TextArea';
import type { BlockResponse } from '#features/threads/be/types.ts';
import { useBlockDraft } from './parts/block-draft.ts';
import GivenAnswer from './parts/GivenAnswer.vue';

type ApprovalAnswer = Extract<BlockResponse, { approved: boolean }>;

interface ApprovalOption {
  label: string;
  variant: 'primary' | 'secondary' | 'danger' | 'neutral';
  /** What pressing it adds to the answer. `approved` and `decision` say whether it allows what is asked */
  flags?: Partial<ApprovalAnswer>;
}

/** Asks for a yes or a no, or for one of several of each, with a reason where that is wanted */
const {
  blockId,
  modelValue = '',
  approveLabel = 'Approve',
  denyLabel = 'Deny',
  reasonPlaceholder = 'Enter your reason...',
  reasonRows = 3,
  options,
  response,
} = defineProps<{
  blockId: string;
  requireReason?: boolean;
  allowReason?: boolean;
  /** The reason there is to begin with */
  modelValue?: string;
  reasonPlaceholder?: string;
  reasonRows?: number;
  approveLabel?: string;
  denyLabel?: string;
  /** Offers, beside a yes or a no, that edits to files are not asked about any more */
  autoAcceptOption?: boolean;
  /** What it is answered with, in place of the yes and the no */
  options?: ApprovalOption[];
  disabled?: boolean;
  response?: BlockResponse | null;
}>();
const emit = defineEmits<{ submit: [answer: ApprovalAnswer] }>();

const LOOKS = {
  primary: { variant: 'solid', tone: 'accent' },
  secondary: { variant: 'soft', tone: 'accent' },
  danger: { variant: 'soft', tone: 'danger' },
  neutral: { variant: 'soft', tone: 'neutral' },
} as const;

const reason = useBlockDraft(blockId, 'reason', modelValue);
const acceptsEdits = useBlockDraft(blockId, 'edits', false);

const choices = computed((): ApprovalOption[] =>
  options?.length
    ? options
    : [
        { label: approveLabel, variant: 'primary', flags: { approved: true, ...(acceptsEdits.value && { autoAccept: true }) } },
        { label: denyLabel, variant: 'neutral', flags: { approved: false } },
      ],
);
const given = computed(() => (response && typeof response === 'object' && 'approved' in response ? response : undefined));

function answer({ flags = {} }: ApprovalOption) {
  const denies = flags.approved === false || flags.decision === 'decline' || flags.decision === 'cancel';
  emit('submit', { ...flags, approved: !denies, reason: reason.value.trim() || undefined });
}
</script>
