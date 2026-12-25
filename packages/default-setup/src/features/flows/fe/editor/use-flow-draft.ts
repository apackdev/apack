// A flow as it is on the screen: what the person made of it since it was stored, step by step, until it is saved whole.
import { computed, shallowRef, toRaw, watch } from 'vue';
import type { Outcome } from '@apackdev/state';
import type { FlowDocument } from '@apackdev/sdk/define';
import { useDraft } from '@apackdev/sdk/fe';
import { isEqual } from '@apackdev/sdk/utils/pure';
import { documentOf, type FlowItem } from '../../model/items.ts';
import { change, redo, undo, undoable, type Undoable } from '../../model/undo.ts';

/** A document, with the revision of what is stored that it was made from */
interface Kept {
  document: FlowDocument;
  revision: number;
}

type Save = (args: { id: string } & Kept) => Promise<Outcome<number, { kind: string; message: string }>>;

/** One draft of the flow that is `stored`. It outlives the editor while it holds something unsaved, but for what can be undone */
export function useFlowDraft(stored: () => FlowItem | null | undefined, write: Save) {
  const form = useDraft(() => {
    const flow = stored();
    return flow && { id: flow.id, kept: { document: documentOf(flow), revision: flow.revision } };
  });
  const states = shallowRef<Undoable<FlowDocument>>();

  watch(
    () => form.fields?.kept,
    (kept) => {
      const document = kept && toRaw(kept).document;
      if (!document) states.value = undefined;
      // What comes back from a save is what was sent, and what led to it can still be undone
      else if (!states.value || !isEqual(states.value.present, document)) states.value = undoable(document);
    },
    { immediate: true, flush: 'sync' },
  );

  const keep = (document: FlowDocument, revision = form.fields!.kept.revision) => (form.fields!.kept = { document, revision });
  const step = (next: Undoable<FlowDocument>) => {
    states.value = next;
    keep(next.present);
  };

  return {
    /** Nothing until the flow is there */
    document: computed(() => states.value?.present),
    /** Edits of the same thing, which `of` names, are undone as one */
    edit: (document: FlowDocument, of?: string) => step(change(states.value!, document, of)),
    undo: () => states.value && step(undo(states.value)),
    redo: () => states.value && step(redo(states.value)),
    canUndo: computed(() => (states.value?.past.length ?? 0) > 0),
    canRedo: computed(() => (states.value?.future.length ?? 0) > 0),

    isDirty: computed(() => form.dirty),
    isSaving: computed(() => form.saving),
    failure: computed(() => form.failure),
    /** Somebody else changed the flow since this was made from it, so it can't be saved over that without being asked */
    isBehind: computed(() => form.dirty && form.fields!.kept.revision !== stored()?.revision),

    async save(): Promise<void> {
      if (!form.dirty) return;
      const saved = await form.save((_changes, { id, kept }) => write({ id, ...kept }));
      // What was changed meanwhile was changed in what is stored now
      if (saved.ok && form.fields && form.fields.kept.revision < saved.value) keep(toRaw(form.fields.kept).document, saved.value);
    },
    /** Gives up what was changed here, for what is stored */
    takeTheirs: () => form.reset(),
    /** Goes on with what is here, which the next save puts in the place of what is stored */
    keepMine: () => keep(states.value!.present, stored()!.revision),
  };
}
