import type { Component } from 'vue';
import { MessageSquareText, SquareFunction } from 'lucide-vue-next';
import type { ScriptFields } from '../model/items.ts';

export const KIND_ICONS: Record<ScriptFields['kind'], Component> = { action: SquareFunction, prompt: MessageSquareText };

/** What a new one is, so that it can be run before a word of it is written */
export const FIRST_LINES: Record<ScriptFields['kind'], Pick<ScriptFields, 'label' | 'code'>> = {
  action: { label: 'New action', code: "return 'Hello';\n" },
  prompt: { label: 'New prompt', code: 'return `Tell me something about apples.`;\n' },
};
