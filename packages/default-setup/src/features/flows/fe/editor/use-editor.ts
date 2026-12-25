// What the parts of the editor share: the flow on the screen, the card that is chosen, and what is done to either.
import { computed, inject, nextTick, provide, ref, shallowRef, useId, watch, type InjectionKey } from 'vue';
import type { FlowDocument } from '@apackdev/sdk/define';
import { useMoveKeys } from '@apackdev/ui/composables/useMoveKeys';
import { cardLeftBy, placeInWords, type Direction } from '../../model/cards.ts';
import { stepInWords, triggerInWords, type FlowCatalog } from '../../model/catalog.ts';
import { findStep, idsOf, type StepPlace } from '../../model/document.ts';
import { addStep, duplicateCard, moveCard, moveStep, patchStep, removeCard, type StepChanges } from '../../model/edits.ts';
import { problemsOf } from '../../model/problems.ts';
import { keptOf, type StepRun } from '../../model/run-tree.ts';
import { pathsFor } from '../../model/shapes.ts';
import { stepOptions, type AddedStep } from './step-options.ts';

interface EditorOptions {
  document: () => FlowDocument | undefined;
  catalog: () => FlowCatalog | undefined;
  /** Edits of the same thing, which `of` names, are undone as one */
  edit: (document: FlowDocument, of?: string) => void;
  /** Each step of the run that is shown, by the step's id. Nothing while none is */
  runs: () => ReadonlyMap<string, StepRun> | undefined;
}

type Editor = ReturnType<typeof createEditor>;
const EDITOR: InjectionKey<Editor> = Symbol('flow editor');

/** Moves the cards alone, and what is beside them stays where it is */
const AMONG_THE_CARDS = { block: 'nearest', inline: 'nearest', container: 'nearest' } as const;

export function provideEditor(options: EditorOptions): Editor {
  const editor = createEditor(options);
  provide(EDITOR, editor);
  return editor;
}

/** For what is drawn in the editor, once the flow is there */
export const useEditor = (): Editor => inject(EDITOR)!;

function createEditor({ document: drawn, catalog: offered, edit, runs }: EditorOptions) {
  // While the flow goes, what shows it reads what was there last
  const document = computed<FlowDocument>((before) => drawn() ?? before!);
  const catalog = computed<FlowCatalog>((before) => offered() ?? before!);

  /** The run that was shown last, which shows what the steps answer after it is closed too */
  const seen = computed<ReadonlyMap<string, StepRun> | undefined>((before) => runs() ?? before);

  const picked = ref<string>();
  /** The card whose form is beside the flow. One that an undo took away is chosen no more */
  const chosen = computed(() => (picked.value !== undefined && idsOf(document.value).has(picked.value) ? picked.value : undefined));

  const cards = useId();
  const cardId = (id: string) => `${cards}-${id}`;
  const cardOf = (id: string) => window.document.getElementById(cardId(id));

  // A run that is shown is followed: the step it came to last is in view
  const reached = computed(() => [...(runs()?.values() ?? [])].at(-1));
  watch(
    () => reached.value?.id,
    () => {
      const step = reached.value?.stepId;
      if (step !== undefined) cardOf(step)?.scrollIntoView(AMONG_THE_CARDS);
    },
    { flush: 'post' },
  );

  /** Puts the focus on a card, once it is there, and chooses it */
  async function goTo(id: string | undefined) {
    picked.value = id;
    await nextTick();
    if (id !== undefined) cardOf(id)?.focus();
  }

  /** Puts the focus where the arrows begin, and chooses nothing. False when there is no card */
  function focusFirst(): boolean {
    const [first] = document.value.triggers;
    if (first) cardOf(first.id)?.focus();
    return first !== undefined;
  }

  /** What is asked about the chosen card, for Enter to go to */
  const form = shallowRef<HTMLElement | null>();
  async function goToForm(id: string) {
    picked.value = id;
    await nextTick();
    form.value?.querySelector<HTMLElement>(':is(input, textarea, button, [role="combobox"]):not(:disabled, [tabindex="-1"])')?.focus();
  }

  function nameOf(id: string): string {
    const step = findStep(document.value, id)?.step;
    const trigger = document.value.triggers.find((own) => own.id === id);
    return step ? stepInWords(catalog.value, step) : trigger ? triggerInWords(catalog.value, trigger.on) : '';
  }

  function move(id: string, direction: Direction): boolean {
    const moved = moveCard(document.value, id, direction);
    if (!moved) return false;
    edit(moved);
    void goTo(id);
    return true;
  }
  const { onMoveKey, shortcuts: moveShortcuts } = useMoveKeys<string>({
    moves: {
      ArrowUp: (id) => move(id, 'up'),
      ArrowDown: (id) => move(id, 'down'),
      ArrowLeft: (id) => move(id, 'left'),
      ArrowRight: (id) => move(id, 'right'),
    },
    placeOf: (id) => placeInWords(document.value, id),
    nameOf,
    controlOf: cardOf,
  });

  return {
    document,
    catalog,
    edit,
    /** What keeps each card from working, by its id */
    problems: computed(() => Map.groupBy(problemsOf(document.value, catalog.value), ({ id }) => id)),
    /** What the chosen card could read */
    paths: computed(() =>
      chosen.value === undefined
        ? []
        : pathsFor(document.value, catalog.value, chosen.value, (step) => keptOf(seen.value?.get(step)?.result)),
    ),
    options: computed(() => stepOptions(catalog.value)),
    runs: computed(runs),

    chosen,
    choose: (id: string | undefined) => {
      picked.value = id;
    },
    goTo,
    focusFirst,
    form,
    goToForm,
    cardId,
    nameOf,
    /** The card that is dragged, while one is */
    dragged: shallowRef<string>(),

    add(place: StepPlace, { step, name }: AddedStep) {
      const made = addStep(document.value, place, step, name);
      edit(made.document);
      void goTo(made.id);
    },
    patch: (id: string, changes: StepChanges, of = '') => edit(patchStep(document.value, id, changes), of && `${id} ${of}`),
    remove(id: string) {
      const next = cardLeftBy(document.value, id);
      edit(removeCard(document.value, id));
      void goTo(next);
    },
    duplicate(id: string) {
      const made = duplicateCard(document.value, id);
      if (!made) return;
      edit(made.document);
      void goTo(made.id);
    },
    move,
    canMove: (id: string, direction: Direction) => {
      const moved = moveCard(document.value, id, direction);
      return moved !== undefined && moved !== document.value;
    },
    onMoveKey,
    moveShortcuts,
    canPut: (id: string, place: StepPlace) => moveStep(document.value, id, place) !== document.value,
    put(id: string, place: StepPlace) {
      edit(moveStep(document.value, id, place));
      void goTo(id);
    },
  };
}
