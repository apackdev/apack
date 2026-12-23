// A text that is saved as it is typed. Another window may type in the same page, and another program write the same file,
// so a save says what was typed over: what others changed elsewhere in it is kept, and where both changed the same lines
// the user is asked. Whatever was typed is kept until it is stored, also when its page isn't shown any more.
import { onScopeDispose, shallowReactive, shallowRef, watch } from 'vue';
import type { Outcome } from '@apackdev/state';

interface Failure {
  readonly kind: string;
  readonly message: string;
  /** What is stored, when it was refused for that */
  readonly text?: string;
}

/** A text as it is stored, and how it is saved */
export interface StoredText {
  /** Which text it is. Under another name it is another one */
  name: string;
  text: string;
  /**
   * Stores a text typed over `base`, and answers what is stored then. It fails as `changed` when that can't hold both
   * what was typed and what others wrote since
   */
  save(text: string, base: string): Promise<Outcome<{ text: string }, Failure>>;
}

export interface SavedText {
  /** The text to show and type in: `v-model="body.text"` */
  text: string;
  /** Whether everything typed is stored */
  readonly isSaved: boolean;
  /** Why something typed isn't stored. It is tried again when more is typed, and by itself when the window was cut off */
  readonly failure: Failure | undefined;
  /** What is stored, when others changed the same lines. Nothing is saved until the user has chosen */
  readonly theirs: string | undefined;
  /** Saves at once, over what others wrote */
  save(): void;
  /** Gives up what was typed for what is stored */
  drop(): void;
}

/** How long a person stops before what they typed is saved */
const PAUSE = 150;
/** How long until a save is tried again that never got there */
const RETRY = 1000;
const NEVER_GOT_THERE = new Set(['disconnected', 'unavailable', 'abandoned']);

interface Draft {
  /** What is shown */
  text: string;
  /** What `text` was typed over. The two are the same when nothing typed is waiting */
  base: string;
  /** What is stored, as it was last heard */
  stored: string;
  /** How often that was heard */
  heard: number;
  /** The text of the save on its way */
  sent: string | undefined;
  /** Whether another was asked for since that one went */
  isAskedAgain: boolean;
  /** The texts of those nobody answered since, any of which may be stored all the same */
  unanswered: readonly string[];
  failure: Failure | undefined;
  save: StoredText['save'];
  /** How many places in the window show it */
  shown: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

/** The texts this window shows, and those it couldn't store yet */
const drafts = new Map<string, Draft>();

/** The text `source` answers, to type in, until the calling scope ends. While it answers nothing there is no text */
export function useSavedText(source: () => StoredText | undefined): SavedText {
  const shown = shallowRef<Draft>();
  let name: string | undefined;

  const leave = () => {
    if (shown.value) {
      shown.value.shown -= 1;
      void send(shown.value);
      forget(name!, shown.value);
    }
    shown.value = name = undefined;
  };
  watch(
    source,
    (now) => {
      if (now?.name !== name) leave();
      if (!now) return;
      if (!shown.value) {
        name = now.name;
        shown.value = drafts.get(name) ?? startDraft(now);
        shown.value.shown += 1;
      }
      hear(shown.value, now.text);
    },
    { immediate: true, flush: 'sync' },
  );
  const saveNow = () => shown.value && void send(shown.value);
  window.addEventListener('pagehide', saveNow);
  onScopeDispose(() => {
    window.removeEventListener('pagehide', saveNow);
    leave();
  });

  return {
    get text() {
      return shown.value?.text ?? '';
    },
    set text(text) {
      if (shown.value) type(shown.value, text);
    },
    get isSaved() {
      return !shown.value || (shown.value.sent === undefined && !isWaiting(shown.value));
    },
    get failure() {
      return shown.value?.failure;
    },
    get theirs() {
      return shown.value && isAtOdds(shown.value) ? shown.value.stored : undefined;
    },
    save() {
      const draft = shown.value;
      if (!draft) return;
      if (isAtOdds(draft)) draft.base = draft.stored;
      draft.failure = undefined;
      void send(draft);
    },
    drop() {
      const draft = shown.value;
      if (!draft) return;
      draft.base = draft.text;
      follow(draft);
    },
  };
}

function startDraft({ name, text, save }: StoredText): Draft {
  const draft: Draft = shallowReactive({
    text,
    base: text,
    stored: text,
    heard: 0,
    sent: undefined,
    isAskedAgain: false,
    unanswered: [],
    failure: undefined,
    save,
    shown: 0,
    timer: undefined,
  });
  drafts.set(name, draft);
  return draft;
}

const isWaiting = (draft: Draft): boolean => draft.text !== draft.base;
const isAtOdds = (draft: Draft): boolean => draft.failure?.kind === 'changed';

/** Lets a text go that nobody shows once all of it is stored */
function forget(name: string, draft: Draft): void {
  const settle = () => {
    if (draft.shown === 0 && draft.sent === undefined && !isWaiting(draft) && drafts.get(name) === draft) drafts.delete(name);
  };
  if (draft.sent === undefined) settle();
  else watch(() => draft.sent, settle, { once: true });
}

function type(draft: Draft, text: string): void {
  draft.text = text;
  follow(draft);
  if (isWaiting(draft)) saveIn(draft, PAUSE);
}

/** Takes in what is stored now, whoever stored it */
function hear(draft: Draft, stored: string): void {
  draft.stored = stored;
  draft.heard += 1;
  follow(draft);
}

/** Shows what is stored, when nothing that was typed is missing there */
function follow(draft: Draft): void {
  if (draft.sent !== undefined) return;
  if (draft.unanswered.includes(draft.stored)) {
    // A save that nobody answered got there after all, and what was typed since was typed over it
    draft.base = draft.stored;
    draft.unanswered = [];
    draft.failure = undefined;
    saveIn(draft, PAUSE);
  }
  if (isWaiting(draft) && draft.text !== draft.stored) return;
  draft.text = draft.base = draft.stored;
  draft.failure = undefined;
}

function saveIn(draft: Draft, delay: number): void {
  clearTimeout(draft.timer);
  draft.timer = setTimeout(() => void send(draft), delay);
}

/** Saves what is waiting, one save at a time, until nothing is */
async function send(draft: Draft): Promise<void> {
  clearTimeout(draft.timer);
  draft.isAskedAgain = draft.sent !== undefined;
  if (draft.isAskedAgain || !isWaiting(draft) || isAtOdds(draft)) return;
  const { text: sent, heard } = draft;
  draft.sent = sent;
  const outcome = await draft.save(sent, draft.base);
  draft.sent = undefined;
  // Whoever stores it also shows it, before the answer when it is followed: what was heard since is no older
  const stored = outcome.ok ? outcome.value.text : outcome.failure.text;
  if (stored !== undefined && draft.heard === heard) draft.stored = stored;
  if (outcome.ok) {
    // What was typed meanwhile was typed over what was sent
    draft.base = sent;
    draft.unanswered = [];
    draft.failure = undefined;
  } else {
    draft.failure = outcome.failure;
    if (NEVER_GOT_THERE.has(outcome.failure.kind)) {
      draft.unanswered = [...draft.unanswered, sent];
      saveIn(draft, RETRY);
    }
  }
  follow(draft);
  if (outcome.ok || draft.isAskedAgain) return send(draft);
}
