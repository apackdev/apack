<template>
  <form aria-label="New message" class="@container mx-auto w-full max-w-[80%] shrink-0 pb-4" @submit.prevent="submit">
    <!-- What is pasted or dropped anywhere on it is attached, and the keys that choose who answers work on all of it -->
    <div
      ref="card"
      role="presentation"
      class="relative flex flex-col rounded-lg border bg-raised transition-colors"
      :class="isDragging ? 'border-info' : isListening ? 'border-danger' : isCommand ? 'border-accent' : 'border-line-strong'"
      @keydown.shift.tab="takeNextMode"
      @keydown.ctrl.tab.prevent="agentPicker?.takeNext()"
      @paste.capture="attachments.paste"
      @dragenter="onDragEnter"
      @dragleave="onDragLeave"
      @dragover.prevent
      @drop.prevent="onDrop"
    >
      <StatusIndicator :anchor="card" />
      <FolderLine v-if="folder" :folder="folder" :anchor="card" @show="emit('show-folder')" />

      <div v-if="isAnyAttached" class="scrollbar-thin mx-4 flex items-end gap-2 overflow-x-auto pt-3">
        <ImageThumbnail
          v-for="(image, index) in images"
          :key="index"
          :src="image.dataUrl"
          :name="image.name"
          removable
          @click="emit('open-picture', image.dataUrl)"
          @remove="attachments.remove(image)"
        />
        <FileBlock
          v-for="(file, index) in files"
          :key="`${index}:${file.path}`"
          :file="file"
          removable
          class="shrink-0"
          @remove="attachments.remove(file)"
        />
      </div>

      <div class="relative min-h-12 w-full" :class="isDragging && 'pointer-events-none'">
        <TiptapEditor
          ref="field"
          v-model="text"
          mode="input"
          variant="chat"
          placeholder="Message the agent"
          :commands="commands"
          :commands-note="note"
          editor-class="w-full px-1.5 pr-2 py-2 rounded-lg min-h-12 focus:outline-none"
          :in-history-mode="history.isShown.value"
          :pause-available="isWorking"
          @update:model-value="onWritten"
          @submit="submit"
          @history-prev="history.showPrevious()"
          @history-next="history.showNext()"
          @clear-input="history.clear(text)"
          @pause="emit('stop')"
          @commands-open="isLookingForCommand = $event"
          @open-revert-menu="goBack"
        />
        <TurnBackList
          v-if="isGoingBack && field?.editor"
          :editor="field.editor"
          :messages="messages"
          @turn-back="turnBack"
          @close="isGoingBack = false"
        />
      </div>

      <div class="flex items-center justify-between gap-2 px-3 pb-2">
        <div class="flex min-w-0 items-center gap-1">
          <Menu :items="tools">
            <IconButton :icon="EllipsisVertical" label="More actions" class="@lg:!hidden" />
          </Menu>
          <IconButton :icon="Hash" label="Add reference" class="!hidden @lg:!inline-flex" @click="addReference" />
          <IconButton :icon="Paperclip" label="Attach file" class="!hidden @lg:!inline-flex" @click="attachments.pickFiles()" />
          <QuickPrompts
            v-model:open="isPromptsOpen"
            :prompts="[...(settings?.chat.quickPrompts ?? [])]"
            :save="(prompts) => threadsSettings.set({ path: ['chat', 'quickPrompts'], value: prompts })"
            :insert-on-number-key="settings?.chat.quickPromptNumberKeyInserts ?? true"
            :anchor="promptsAnchor"
            :chat-text="chatText"
            :shortcut="shortcuts['quick-prompts']"
          />
          <IconButton
            v-if="isSpeechSupported"
            :icon="isListening ? MicOff : Mic"
            :label="isListening ? 'Stop voice input' : 'Voice input'"
            :tone="isListening ? 'danger' : 'neutral'"
            :shortcut="shortcuts.dictate"
            class="!hidden @lg:!inline-flex"
            @click="toggleSpeech"
          />
          <div
            role="group"
            aria-label="Agent, model and mode"
            class="inline-flex min-w-0 divide-x divide-line overflow-hidden rounded-lg border border-line"
          >
            <AgentPicker ref="agentPicker" :agent="where.agent" @choose="emit('choose', $event)" />
            <ModelPicker
              ref="modelPicker"
              :chosen="chosen"
              :found="models"
              :note="modelsNote"
              @look="lookForModels"
              @choose="emit('choose', $event)"
            />
            <ModePicker
              ref="modePicker"
              :chosen="chosen"
              :without="models.withoutModes"
              @look="lookForModels"
              @choose="emit('choose', $event)"
            />
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <Tooltip v-if="canStop" text="Stop the agent (Esc, or Esc twice while typing)">
            <Button :icon="Square" aria-label="Stop" @click="emit('stop')"><span class="hidden @lg:inline">Stop</span></Button>
          </Tooltip>
          <Button type="submit" variant="solid" tone="accent" aria-label="Send" :disabled="!text.trim() && !isAnyAttached">
            <span class="hidden @lg:inline">Send</span>
            <CornerDownLeft class="-rotate-45" :size="16" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue';
import { CornerDownLeft, EllipsisVertical, Hash, Mic, MicOff, Paperclip, Sparkle, Square } from 'lucide-vue-next';
import { focusUnlessCovered, notify, useSurfaceDraft, useSurfaceMemory } from '@apackdev/sdk/fe';
import { useExternalFileDrag } from '@apackdev/ui/composables/useExternalFileDrag';
import { DOUBLE_ESC_MS } from '@apackdev/ui/components/tiptap/composables/createEditorKeyboard';
import { commandIn } from '@apackdev/ui/components/tiptap/extensions/command-suggestion';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import Tooltip from '@apackdev/ui/design/Tooltip';
import { imagePaste } from '#extensions/tiptap/image-paste.ts';
import { useAgentModels } from '#features/agents/agent-models.ts';
import type { Choice, Where } from '#features/agents/be/agents.ts';
import type { Chosen } from '#features/agents/be/views.ts';
import { useFeature, useSettings } from '#generated/fe.ts';
import { ref as featureRef } from '#generated/ref.ts';
import type { ContextReference, MessageReferences, ShownMessage } from '../../be/types.ts';
import { asTyped } from '../../one-line.ts';
import AgentPicker from './AgentPicker.vue';
import { upload, useAttachments, type Attachments } from './composables/useAttachments.ts';
import { useFreeEscape } from './composables/useFreeEscape.ts';
import type { Written } from './composables/useSaying.ts';
import { useSentHistory } from './composables/useSentHistory.ts';
import { useSlashCommands } from './composables/useSlashCommands.ts';
import { useSpeechRecognition } from './composables/useSpeechRecognition.ts';
import { useTypedChoices } from './composables/useTypedChoices.ts';
import FileBlock from './FileBlock.vue';
import FolderLine from './FolderLine.vue';
import ImageThumbnail from './ImageThumbnail.vue';
import ModelPicker from './ModelPicker.vue';
import ModePicker from './ModePicker.vue';
import QuickPrompts from './QuickPrompts.vue';
import StatusIndicator from './status-indicator.vue';
import type { TurnBack } from './turn-back.ts';
import TurnBackList from './TurnBackList.vue';

/** Where a message is written, and who it goes to is chosen */
const props = defineProps<{
  /** Where it goes: the thread, or how one is started with it, and in either to which agent */
  where: Where;
  /** How that one works. Not known yet as the window opens */
  chosen?: Chosen;
  /** What was said there */
  messages: readonly ShownMessage[];
  /** Its agent is at work, which Escape stops */
  isWorking: boolean;
  /** There is something of the agent's to stop: its work, or what it waits for the user to say */
  canStop: boolean;
  /** Where that one works */
  folder?: string;
  /** Where the pointer was as the quick prompts were asked for by their keys */
  quickPromptsAt: { readonly x: number; readonly y: number } | null;
  /** The keys to dictate by are held */
  isDictating: boolean;
  /** Says what was written, and answers whether it was said */
  say: (written: Written) => Promise<boolean>;
}>();

const emit = defineEmits<{
  stop: [];
  choose: [choice: Choice];
  /** Starts another chat in the same folder, for what is written from here on */
  'start-anew': [];
  'turn-back': [message: ShownMessage, how: TurnBack];
  'open-picture': [src: string];
  'show-folder': [];
  'close-quick-prompts': [];
  /** Something is written in it by a key from anywhere in the window, which the user is to see */
  show: [];
}>();

const threadsSettings = useSettings('threads');
const settings = computed(() => threadsSettings.value.value);
const { shortcuts } = useFeature('threads');

const card = useTemplateRef('card');
const field = useTemplateRef('field');
const agentPicker = useTemplateRef('agentPicker');
const pickers = { model: useTemplateRef('modelPicker'), mode: useTemplateRef('modePicker') };

// ─── Who answers ────────────────────────────────────────────────────
const { found: models, note: modelsNote, look: lookForModels, isKnown } = useAgentModels(() => props.where);
const choices = useTypedChoices({
  chosen: () => (isKnown.value ? props.chosen : undefined),
  found: () => models.value,
  look: lookForModels,
  choose: (choice) => emit('choose', choice),
  open: (picker) => pickers[picker].value?.open(),
});

/** In the text, Shift+Tab takes the next mode. On the buttons around it, it goes back to the one before */
function takeNextMode(event: KeyboardEvent) {
  if (!(event.target as HTMLElement).closest('.ProseMirror')) return;
  event.preventDefault();
  choices.takeNextMode();
}

// ─── What is written ────────────────────────────────────────────────
/** Kept when the chat is drawn anew, as it is when the server was restarted */
const text = useSurfaceDraft(featureRef('threads'), 'message', '');
const { images, files, isAny: isAnyAttached, ...attachments } = useAttachments();

const write = (written: string) => field.value?.editor?.commands.setContent(written);
const history = useSentHistory(write);

/** The list of what it can begin with is open */
const isLookingForCommand = ref(false);
const { commands, note, chatCommandCalled, saidBy } = useSlashCommands(
  () => props.where,
  () => isLookingForCommand.value,
  () => models.value.models.find(({ id }) => id === props.chosen?.model)?.efforts ?? [],
);
/** Whether it begins with a command */
const isCommand = ref(false);

function onWritten(written: string) {
  history.changed();
  const { editor } = field.value ?? {};
  isCommand.value = !!editor && !!commandIn(editor);
  // The list of earlier messages stands beside an empty text
  if (written.trim()) isGoingBack.value = false;
}

/** The threads and pages it names, which go with it */
function named(): ContextReference[] {
  const found: ContextReference[] = [];
  field.value?.editor?.state.doc.descendants(({ type, attrs }) => {
    if (type.name === 'reference') {
      found.push({ refType: attrs.refType, refId: attrs.refId, shortCode: attrs.shortCode, label: attrs.label });
    }
  });
  return found;
}

/** Puts something where it is written, before what is there */
function putBack(written: string) {
  write([written, text.value].filter((part) => part.trim()).join('\n\n'));
}

/** Empties it once what is written there was done */
function clear() {
  history.remember(text.value.trim());
  field.value?.editor?.commands.clearContent(true);
}

async function submit() {
  const { editor } = field.value ?? {};
  const written = text.value.trim();
  if (!editor || (!written && !isAnyAttached.value)) return;

  const begins = commandIn(editor);
  // Also where the list of them was closed on its name. An agent may know that one too, and do something else for it
  const command = chatCommandCalled(begins?.command.name ?? /^\/(\S+)$/.exec(written)?.[1]);
  if (!command) return void sayWritten(saidBy(written, begins));
  const words = begins?.text ?? '';
  // The agent may be asked first, and the user write on meanwhile
  const isAsWritten = () => text.value.trim() === written;
  if (command === 'new' || command === 'clear') {
    // What follows its name stays, with what is attached, for the chat that starts
    write(words);
    emit('start-anew');
  } else if (command === 'plan' && words) {
    const mode = await choices.modeToPlanIn();
    if (mode !== undefined && isAsWritten()) void sayWritten({ text: words, mode, context: [] });
  } else if ((await choices.carryOut(command, asTyped(words))) && isAsWritten()) clear();
}

/** Says what is written, which is there again where that could not be said */
async function sayWritten({ context: ofPage, ...said }: Omit<Written, 'references'> & { context: ContextReference[] }) {
  const written = text.value.trim();
  const context = [...named(), ...ofPage];
  const attached = attachments.take();
  clear();
  const isSaid = await props.say({ ...said, references: referencesOf(attached, context) });
  if (isSaid) return;
  putBack(written);
  attachments.putBack(attached);
}

/** What goes with a message, once its images are uploaded */
async function referencesOf(attached: Attachments, context: ContextReference[]): Promise<MessageReferences | undefined> {
  const references = {
    ...(await upload(attached, props.where.threadId ?? 'chat-attachments')),
    ...(context.length > 0 && { context }),
  };
  return Object.keys(references).length > 0 ? references : undefined;
}

watch(
  () => field.value?.editor,
  (editor) => editor?.registerPlugin(imagePaste((url) => void attachments.addImageAt(url))),
);
const { isDragging, onDragEnter, onDragLeave, onDrop } = useExternalFileDrag({ onDrop: attachments.drop });

/** Opens the list of what can be named, which the sign does as it is typed */
function addReference() {
  field.value?.editor
    ?.chain()
    .focus()
    .command(({ tr }) => {
      tr.insertText('#');
      return true;
    })
    .run();
}

// ─── Where the keys go ──────────────────────────────────────────────
const focus = () => field.value?.focus('end');

/** Whether they were in it as it was taken away, to be drawn anew once the server was restarted. A window opens with them here */
const hadKeys = useSurfaceMemory(featureRef('threads'), 'message-keys', true);
onBeforeUnmount(() => {
  hadKeys.value = card.value!.contains(document.activeElement);
});
// Its text is there a moment after the rest of it, and as it is made it has the place to write at its start. What the user has
// gone to meanwhile keeps them
watch(
  () => field.value?.editor,
  (editor) => editor?.on('create', () => hadKeys.value && document.activeElement === document.body && focusUnlessCovered(focus)),
  { once: true },
);

// ─── Quick prompts ──────────────────────────────────────────────────
const isPromptsOpen = ref(false);
/** By their keys they open where the pointer is, and else at their button */
const promptsAnchor = computed(() => {
  if (!props.quickPromptsAt) return undefined;
  const { x, y } = props.quickPromptsAt;
  return { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) };
});
watch(promptsAnchor, (anchor) => {
  isPromptsOpen.value = !!anchor;
});
watch(isPromptsOpen, (isOpen) => {
  if (!isOpen && props.quickPromptsAt) emit('close-quick-prompts');
});
/** The text one goes into that was taken with no other text to put it in */
function chatText() {
  emit('show');
  return field.value?.editor?.view.dom ?? null;
}

// ─── Speaking ───────────────────────────────────────────────────────
const {
  isSupported: isSpeechSupported,
  isListening,
  toggle: toggleSpeech,
  start: startSpeech,
  stop: stopSpeech,
} = useSpeechRecognition({
  onResult(heard) {
    if (heard.trim()) field.value?.editor?.commands.insertContent(`${heard.trim()}. `);
  },
  onError: (why, hadBegun) =>
    notify({ kind: 'warning', title: hadBegun ? 'Voice input stopped' : "Couldn't start voice input", text: why }),
  maxDurationMs: () => settings.value && settings.value.recordingLimitMinutes * 60_000,
});

// It listens for as long as its keys are held, and where its button was pressed until another key is
watch(
  () => props.isDictating,
  (isHeld) => {
    if (!isHeld) return void stopSpeech();
    emit('show');
    void startSpeech();
  },
);
const onKeyup = () => isListening.value && void stopSpeech();
onMounted(() => window.addEventListener('keyup', onKeyup));
onUnmounted(() => window.removeEventListener('keyup', onKeyup));

// ─── Escape, and going back ─────────────────────────────────────────
const isGoingBack = ref(false);
function goBack() {
  emit('show');
  // The list takes the keys of the text
  focus();
  isGoingBack.value = true;
}
function turnBack(message: ShownMessage, how: TurnBack) {
  isGoingBack.value = false;
  emit('turn-back', message, how);
}

/** When it was pressed last while there was nothing to stop */
let escapedAt = 0;
// In the text, the editor answers for it
useFreeEscape(() => {
  if (props.isWorking) return emit('stop');
  if (text.value.trim()) return;
  const isSecond = Date.now() - escapedAt < DOUBLE_ESC_MS;
  escapedAt = isSecond ? 0 : Date.now();
  if (isSecond) goBack();
});

// ─── What a narrow one has in a menu ────────────────────────────────
const tools = computed((): MenuItem[] => [
  { label: 'Add reference', icon: Hash, run: addReference },
  { label: 'Attach file', icon: Paperclip, run: () => void attachments.pickFiles() },
  { label: 'Quick prompts', icon: Sparkle, shortcut: shortcuts['quick-prompts'], run: () => (isPromptsOpen.value = true) },
  ...(isSpeechSupported.value
    ? [
        {
          label: isListening.value ? 'Stop voice input' : 'Voice input',
          icon: isListening.value ? MicOff : Mic,
          shortcut: shortcuts.dictate,
          run: toggleSpeech,
        },
      ]
    : []),
]);

defineExpose({
  focus,
  /** Puts what a message said where it is written, with what was attached to it */
  fill({ text: said, references }: Pick<ShownMessage, 'text' | 'references'>) {
    putBack(said);
    if (references) void attachments.restore(references);
    focus();
  },
});
</script>
