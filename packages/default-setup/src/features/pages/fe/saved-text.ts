// A text that is saved as it is typed. Another window may type in the same page, and another program write the same file,
// so a save says what was typed over: what others changed elsewhere in it is kept, and where both changed the same lines
// the user is asked. Whatever was typed is kept until it is stored, also when its page isn't shown any more, and when the
// window is gone: it is saved then once its page is shown again.
import { onScopeDispose, shallowReactive, shallowRef, watch } from 'vue';
import { surfaceDrafts } from '@apackdev/sdk/fe';
import type { Outcome } from '@apackdev/state';
import { ref } from '#generated/ref.ts';

interface Failure {
  readonly kind: string;
  readonly message: string;
  /** What is stored, when it was refused for that */
  readonly text?: string;
}

/** A text as it is stored, and how it is saved */
export interface StoredText {
  /** Which text it is, as `<whose it is>/<which of its texts>`. Under another name it is another one */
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
/** Whether something wasn't done because the window is cut off, which says nothing about what was asked */
export const isCutOff = ({ kind }: { kind: string }): boolean => ['disconnected', 'unavailable', 'abandoned'].includes(kind);

interface Draft {
  name: string;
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
  /** Ends when no other save follows that one */
  sending: Promise<void> | undefined;
  /** Whether one more was asked for since that one went */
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

/** What of a draft the next window needs. One on its way may be stored, though nobody is there to be answered any more */
type Kept = Pick<Draft, 'text' | 'base' | 'unanswered'>;
/** The drafts with something waiting in them, those of pages that weren't shown yet since the window opened among them */
const kept = surfaceDrafts(ref('pages'));
const PREFIX = 'text:';
const keptOf = (whose: string): string[] => kept.names().filter((name) => name.startsWith(`${PREFIX}${whose}/`));

function keep(draft: Draft): void {
  const { name, text, base, sent, unanswered } = draft;
  // What was typed in something that is gone isn't kept, whatever becomes of the save on its way
  if (drafts.get(name) !== draft) return;
  const waiting: Kept = { text, base, unanswered: sent === undefined ? unanswered : [...unanswered, sent] };
  kept.set(PREFIX + name, isWaiting(draft) ? waiting : undefined);
}

/** The text `source` answers, to type in, until the calling scope ends. While it answers nothing there is no text */
export function useSavedText(source: () => StoredText | undefined): SavedText {
  const shown = shallowRef<Draft>();

  const leave = () => {
    const left = shown.value;
    if (!left) return;
    shown.value = undefined;
    left.shown -= 1;
    void send(left);
  };
  watch(
    source,
    (now) => {
      if (now?.name !== shown.value?.name) leave();
      if (!now) return;
      if (!shown.value) {
        shown.value = drafts.get(now.name) ?? startDraft(now);
        shown.value.shown += 1;
      }
      shown.value.save = now.save;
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
  const before = kept.get(PREFIX + name) as Kept | undefined;
  const draft: Draft = shallowReactive({
    name,
    text: before?.text ?? text,
    base: before?.base ?? text,
    stored: text,
    heard: 0,
    sent: undefined,
    sending: undefined,
    isAskedAgain: false,
    unanswered: before?.unanswered ?? [],
    failure: undefined,
    save,
    shown: 0,
    timer: undefined,
  });
  drafts.set(name, draft);
  if (isWaiting(draft)) saveIn(draft, PAUSE);
  return draft;
}

const isWaiting = (draft: Draft): boolean => draft.text !== draft.base;
const isAtOdds = (draft: Draft): boolean => draft.failure?.kind === 'changed';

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

/** Shows what is stored, when nothing that was typed is missing there, and keeps what is */
function follow(draft: Draft): void {
  if (draft.sent === undefined) takeIn(draft);
  keep(draft);
}

function takeIn(draft: Draft): void {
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

/** Saves what is waiting, and ends once that is stored or was refused. A text that nobody shows is let go then */
function send(draft: Draft): Promise<void> {
  clearTimeout(draft.timer);
  draft.isAskedAgain = draft.sending !== undefined;
  if (!draft.sending && isWaiting(draft) && !isAtOdds(draft)) draft.sending = saveWaiting(draft);
  if (!draft.sending) letGo(draft);
  return draft.sending ?? Promise.resolve();
}

function letGo(draft: Draft): void {
  if (draft.shown === 0 && !isWaiting(draft)) drafts.delete(draft.name);
}

/** One save at a time, until nothing is waiting or one was refused */
async function saveWaiting(draft: Draft): Promise<void> {
  while (isWaiting(draft) && !isAtOdds(draft)) {
    draft.isAskedAgain = false;
    if (!(await saveOnce(draft)) && !draft.isAskedAgain) break;
  }
  draft.sending = undefined;
  letGo(draft);
}

async function saveOnce(draft: Draft): Promise<boolean> {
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
    if (isCutOff(outcome.failure)) {
      draft.unanswered = [...draft.unanswered, sent];
      saveIn(draft, RETRY);
    }
  }
  follow(draft);
  return outcome.ok;
}

const textsOf = (whose: string): Draft[] => [...drafts.values()].filter(({ name }) => name.startsWith(`${whose}/`));

/** Saves at once what was typed in any text of something, or of what is in it, and answers whether all of that is stored */
export async function saveTexts(whose: string): Promise<boolean> {
  const texts = textsOf(whose);
  await Promise.all(texts.map(send));
  return !texts.some(isWaiting);
}

/** Goes on with the texts of something that has another name now */
export function renameTexts(before: string, now: string): void {
  for (const name of keptOf(before)) {
    kept.set(PREFIX + now + name.slice(PREFIX.length + before.length), kept.get(name));
    kept.set(name, undefined);
  }
  for (const draft of textsOf(before)) {
    drafts.delete(draft.name);
    draft.name = now + draft.name.slice(before.length);
    drafts.set(draft.name, draft);
    // What was typed while it got its name may have gone to the old one
    saveIn(draft, PAUSE);
  }
}

/** Lets go of what was typed in the texts of something that is gone */
export function dropTexts(whose: string): void {
  for (const name of keptOf(whose)) kept.set(name, undefined);
  for (const draft of textsOf(whose)) {
    clearTimeout(draft.timer);
    drafts.delete(draft.name);
  }
}
